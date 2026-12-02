import { randomBytes, createHash } from 'crypto'
import { ROLE_TEMPLATES } from 'src/iam/role-templates/role-templates.constants'
import { NON_ADMIN_PERMISSIONS, PATIENT_PORTAL_ROLE_CODE, TENANT_ADMIN_ROLE } from 'src/iam/constants/system-roles.constants'
import { SEPARATION_OF_DUTIES_RULES } from 'src/iam/constants/separation-of-duties.constants'
import { PATIENT_PORTAL_ROLE, PORTAL_PERMISSION } from 'src/portal/core/constants/portal.constants'
import { hashPassword } from 'src/utils/utils'
import { DEPARTMENTS, EMAIL_DOMAIN, FACILITIES, FacilityKey, PLATFORM_PASSWORD, STAFF, STAFF_PASSWORD, TENANT } from '../data/people'
import { SeedContext } from '../lib/seed-context'
import { SeedState } from '../lib/state'
import { day } from '../lib/time'

export const PLATFORM_EMAIL = 'plataforma@hospital.test'
const INVITED_EMAIL = `nuevo.medico@${EMAIL_DOMAIN}`
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

/** Usuario por correo (identidad global); la contraseña se hashea solo al crear, con el mismo bcrypt de la API. */
export async function ensureUser(
  ctx: SeedContext,
  email: string,
  password: string,
  role: 'doctor' | 'nurse' | 'patient',
  extra: { isPlatformAdmin?: boolean; status?: string } = {}
): Promise<string> {
  const { row } = await ctx.ensure('users', { email }, async () => ({
    id: ctx.uid(`user:${email}`),
    password_hash: await hashPassword(password),
    role,
    status: extra.status ?? 'active',
    is_platform_admin: extra.isPlatformAdmin ?? false
  }))
  return row.id
}

/** Fase de plataforma: el alta de tenants exige `app.is_platform = true` (política tenants_insert). */
export async function seedPlatform(ctx: SeedContext, state: SeedState): Promise<void> {
  state.platformUserId = await ensureUser(ctx, PLATFORM_EMAIL, PLATFORM_PASSWORD, 'doctor', { isPlatformAdmin: true })
  await ctx.setRls({ userId: state.platformUserId, isPlatform: true })
  const { row } = await ctx.ensure('tenants', { slug: TENANT.slug }, () => ({ id: ctx.uid(`tenant:${TENANT.slug}`), name: TENANT.name, status: 'active' }))
  state.tenantId = row.id
  state.credentials.push({ role: 'Administrador de plataforma', email: PLATFORM_EMAIL, password: PLATFORM_PASSWORD, scope: 'Plataforma (todos los tenants)' })
}

/** Sedes, departamentos y roles (sistema + plantillas de cargos), validando separación de funciones. */
export async function seedOrganization(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  for (const key of Object.keys(FACILITIES) as FacilityKey[]) {
    const facility = FACILITIES[key]
    const { row } = await ctx.ensure('facilities', { tenant_id: tenantId, code: facility.code }, () => ({
      id: ctx.uid(`facility:${facility.code}`),
      name: facility.name,
      timezone: 'America/Bogota',
      status: 'active'
    }))
    state.facilities[key] = row.id
    for (const department of DEPARTMENTS[key]) {
      const dep = await ctx.ensure('departments', { tenant_id: tenantId, facility_id: row.id, code: department.code }, () => ({
        id: ctx.uid(`department:${facility.code}:${department.code}`),
        name: department.name,
        status: 'active'
      }))
      state.departments[`${key}:${department.code}`] = dep.row.id
    }
  }

  const permissionRows = await ctx.query<{ id: string; code: string }>('SELECT "id", "code" FROM "permissions"')
  const permissionIds = new Map(permissionRows.map(row => [row.code, row.id]))

  const roleDefinitions = [
    {
      code: TENANT_ADMIN_ROLE.code,
      name: TENANT_ADMIN_ROLE.name,
      description: TENANT_ADMIN_ROLE.description,
      permissions: permissionRows.map(row => row.code).filter(code => !NON_ADMIN_PERMISSIONS.includes(code)),
      system: true
    },
    { code: PATIENT_PORTAL_ROLE_CODE, name: PATIENT_PORTAL_ROLE.name, description: PATIENT_PORTAL_ROLE.description, permissions: [PORTAL_PERMISSION], system: true },
    ...ROLE_TEMPLATES.map(template => ({ ...template, system: false }))
  ]

  for (const definition of roleDefinitions) {
    // Un rol por sí solo no puede reunir permisos incompatibles (salvo tenant_admin, por diseño).
    if (!definition.system) assertNoSodViolation(definition.permissions, `role ${definition.code}`)
    const { row } = await ctx.ensure('roles', { tenant_id: tenantId, code: definition.code }, () => ({
      id: ctx.uid(`role:${definition.code}`),
      name: definition.name,
      description: definition.description,
      status: 'active'
    }))
    state.roles[definition.code] = row.id
    for (const code of definition.permissions) {
      const permissionId = permissionIds.get(code)
      if (!permissionId) throw new Error(`Permission ${code} is not seeded; run migrations first`)
      await ctx.ensure('role_permissions', { role_id: row.id, permission_id: permissionId })
    }
  }
}

function assertNoSodViolation(permissions: string[], subject: string): void {
  const codes = new Set(permissions)
  const violations = SEPARATION_OF_DUTIES_RULES.filter(rule => rule.permissions.every(code => codes.has(code)))
  if (violations.length) throw new Error(`Separation of duties violated by ${subject}: ${violations.map(v => v.code).join(', ')}`)
}

async function rolePermissions(ctx: SeedContext, roleIds: string[]): Promise<string[]> {
  const rows = await ctx.query<{ code: string }>(
    'SELECT DISTINCT p."code" FROM "role_permissions" rp JOIN "permissions" p ON p."id" = rp."permission_id" WHERE rp."role_id" = ANY($1::uuid[])',
    [roleIds]
  )
  return rows.map(row => row.code)
}

/** Usuarios del personal, membresías, roles con su alcance, sedes asignadas e invitación pendiente. */
export async function seedStaff(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  const templateScope = new Map(ROLE_TEMPLATES.map(template => [template.code, template.scope]))

  for (const person of STAFF) {
    const userId = await ensureUser(ctx, person.email, STAFF_PASSWORD, person.userRole)
    state.users[person.key] = userId
    const membership = await ctx.ensure('memberships', { user_id: userId, tenant_id: tenantId }, () => ({
      id: ctx.uid(`membership:${person.email}`),
      status: 'active'
    }))
    state.memberships[person.key] = membership.row.id

    const roleId = state.roles[person.roleCode]
    // Alcance como en las plantillas: roles de sede se asignan por sede; los de tenant, sin sede.
    const scopes: Array<string | null> = templateScope.get(person.roleCode) === 'facility' ? person.facilities.map(key => state.facilities[key]) : [null]
    if (person.roleCode !== TENANT_ADMIN_ROLE.code) assertNoSodViolation(await rolePermissions(ctx, [roleId]), `membership ${person.email}`)
    for (const facilityId of scopes) {
      await ctx.ensure('membership_roles', { membership_id: membership.row.id, role_id: roleId, facility_id: facilityId }, () => ({
        id: ctx.uid(`membership_role:${person.email}:${person.roleCode}:${facilityId ?? 'tenant'}`)
      }))
    }
    for (const key of person.facilities) {
      await ctx.ensure('facility_assignments', { membership_id: membership.row.id, facility_id: state.facilities[key] }, () => ({
        id: ctx.uid(`facility_assignment:${person.email}:${key}`),
        status: 'active'
      }))
    }
    state.credentials.push({
      role: person.roleCode,
      email: person.email,
      password: STAFF_PASSWORD,
      scope: person.facilities.map(key => FACILITIES[key].code).join(', ')
    })
  }

  // Invitación pendiente: el usuario queda inactivo hasta aceptarla (flujo de IamService.invite).
  const invitedId = await ensureUser(ctx, INVITED_EMAIL, randomBytes(32).toString('hex'), 'doctor', { status: 'inactive' })
  const invitedMembership = await ctx.ensure('memberships', { user_id: invitedId, tenant_id: tenantId }, () => ({ id: ctx.uid(`membership:${INVITED_EMAIL}`), status: 'active' }))
  await ctx.ensure('membership_roles', { membership_id: invitedMembership.row.id, role_id: state.roles.physician, facility_id: state.facilities.NORTE }, () => ({
    id: ctx.uid(`membership_role:${INVITED_EMAIL}:physician`)
  }))
  await ctx.ensure('facility_assignments', { membership_id: invitedMembership.row.id, facility_id: state.facilities.NORTE }, () => ({
    id: ctx.uid(`facility_assignment:${INVITED_EMAIL}:NORTE`),
    status: 'active'
  }))
  await ctx.ensureById('user_invitations', INVITED_EMAIL, () => ({
    user_id: invitedId,
    tenant_id: tenantId,
    // Solo se guarda el hash; el token en claro no existe (se re-envía la invitación desde la API).
    token_hash: sha256(`seed-invitation:${INVITED_EMAIL}:${randomBytes(16).toString('hex')}`),
    expires_at: new Date(Date.now() + 7 * 86_400_000),
    created_by: state.users.it
  }))
}

/** Fichas de empleados (consecutivo EMP-xxxxxx) y novedades laborales inmutables. */
export async function seedEmployees(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  const code = async () => `EMP-${String(await ctx.nextSequence(tenantId, 'employee', 'all')).padStart(6, '0')}`
  const employees: Record<string, string> = {}

  for (const person of STAFF) {
    const { row } = await ctx.ensure('employees', { tenant_id: tenantId, document_type: 'CC', document_number: person.documentNumber }, async () => ({
      id: ctx.uid(`employee:${person.documentNumber}`),
      user_id: state.users[person.key],
      employee_code: await code(),
      first_name: person.firstName,
      last_name: person.lastName,
      birth_date: person.birthDate,
      sex: person.sex,
      phone: person.phone,
      personal_email: `${person.email.split('@')[0]}.personal@correo.test`,
      address: 'Bogotá D.C.',
      emergency_contact_name: 'Contacto familiar registrado',
      emergency_contact_phone: '6017000000',
      emergency_contact_relationship: 'Familiar',
      position_title: person.position,
      department_id: state.departments[`${person.facilities[0]}:${person.department}`],
      primary_facility_id: state.facilities[person.facilities[0]],
      contract_type: person.contractType,
      hire_date: person.hireDate,
      work_schedule: 'tiempo_completo',
      base_salary: person.salary,
      status: 'activo',
      profession: person.profession ?? null,
      professional_license_number: person.license ?? null,
      // Una tarjeta próxima a vencer alimenta la alerta de licencias (ventana de 60 días).
      professional_license_expires_at: person.license ? (person.key === 'nurse' ? day(45) : day(900)) : null,
      created_by: state.users.hr
    }))
    employees[person.key] = row.id
  }

  // Personal sin acceso al sistema: auxiliar en vacaciones y camillero retirado.
  const auxiliary = await ctx.ensure('employees', { tenant_id: tenantId, document_type: 'CC', document_number: '1026789123' }, async () => ({
    id: ctx.uid('employee:1026789123'),
    employee_code: await code(),
    first_name: 'Luz Dary',
    last_name: 'Cárdenas Moreno',
    birth_date: '1991-03-08',
    sex: 'F',
    phone: '3008889911',
    position_title: 'Auxiliar de enfermería',
    department_id: state.departments['PRINCIPAL:HOSP'],
    primary_facility_id: state.facilities.PRINCIPAL,
    contract_type: 'termino_indefinido',
    hire_date: '2019-02-04',
    work_schedule: 'tiempo_completo',
    base_salary: 2350000,
    status: 'vacaciones',
    profession: 'Auxiliar de enfermería',
    created_by: state.users.hr
  }))
  if (auxiliary.created) {
    await ctx.ensureById('employee_novelties', 'aux-vacaciones', () => ({
      tenant_id: tenantId,
      employee_id: auxiliary.row.id,
      type: 'vacaciones',
      start_date: day(-3),
      end_date: day(12),
      previous_status: 'activo',
      new_status: 'vacaciones',
      reason: 'Disfrute de 15 días hábiles de vacaciones del periodo 2025-2026',
      created_by: state.users.hr
    }))
  }

  const retired = await ctx.ensure('employees', { tenant_id: tenantId, document_type: 'CC', document_number: '79234111' }, async () => ({
    id: ctx.uid('employee:79234111'),
    employee_code: await code(),
    first_name: 'Álvaro',
    last_name: 'Pinzón Rueda',
    birth_date: '1965-12-14',
    sex: 'M',
    position_title: 'Camillero',
    department_id: state.departments['PRINCIPAL:URG'],
    primary_facility_id: state.facilities.PRINCIPAL,
    contract_type: 'termino_fijo',
    hire_date: '2012-06-01',
    termination_date: day(-40),
    termination_reason: 'Reconocimiento de pensión de vejez',
    work_schedule: 'tiempo_completo',
    base_salary: 1750000,
    status: 'retirado',
    created_by: state.users.hr
  }))
  if (retired.created) {
    await ctx.ensureById('employee_novelties', 'retired-retiro', () => ({
      tenant_id: tenantId,
      employee_id: retired.row.id,
      type: 'retiro',
      start_date: day(-40),
      previous_status: 'activo',
      new_status: 'retirado',
      reason: 'Reconocimiento de pensión de vejez',
      created_by: state.users.hr
    }))
  }

  // Novedades sin cambio de estado sobre personal activo.
  await ctx.ensureById('employee_novelties', 'nurse-salary', () => ({
    tenant_id: tenantId,
    employee_id: employees.nurse,
    type: 'cambio_salario',
    previous_status: 'activo',
    new_status: 'activo',
    previous_value: { baseSalary: 4300000 },
    new_value: { baseSalary: 4600000 },
    reason: 'Ajuste salarial anual',
    created_by: state.users.hr
  }))
  await ctx.ensureById('employee_novelties', 'physician2-sede', () => ({
    tenant_id: tenantId,
    employee_id: employees.physician2,
    type: 'cambio_sede',
    previous_status: 'activo',
    new_status: 'activo',
    previous_value: { primaryFacilityId: state.facilities.NORTE },
    new_value: { primaryFacilityId: state.facilities.PRINCIPAL },
    reason: 'Apertura de agenda de hospitalización en la sede principal',
    created_by: state.users.hr
  }))
}
