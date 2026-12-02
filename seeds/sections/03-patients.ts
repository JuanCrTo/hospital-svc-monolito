import { NO_KNOWN_ALLERGIES_LABEL } from 'src/allergy/constants/allergy.constants'
import { PATIENT_PASSWORD, PATIENTS, PatientKey } from '../data/people'
import { SeedContext } from '../lib/seed-context'
import { SeedState } from '../lib/state'
import { at, day } from '../lib/time'
import { ensureUser } from './01-organization'

/** Ficha del paciente + cuenta del portal (flujo de RegistrationService.selfRegister) cuando aplica. */
export async function seedPatients(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  for (const patient of PATIENTS) {
    let userId: string | null = null
    if (patient.portalEmail) {
      userId = await ensureUser(ctx, patient.portalEmail, PATIENT_PASSWORD, 'patient')
      const membership = await ctx.ensure('memberships', { user_id: userId, tenant_id: tenantId }, () => ({ id: ctx.uid(`membership:${patient.portalEmail}`), status: 'active' }))
      await ctx.ensure('membership_roles', { membership_id: membership.row.id, role_id: state.roles.patient_portal, facility_id: null }, () => ({
        id: ctx.uid(`membership_role:${patient.portalEmail}:patient_portal`)
      }))
      state.credentials.push({ role: `patient_portal (${patient.firstname} ${patient.lastname})`, email: patient.portalEmail, password: PATIENT_PASSWORD, scope: 'Portal del paciente' })
    }

    const { row } = await ctx.ensure('patients', { tenant_id: tenantId, identification: patient.identification }, () => ({
      id: ctx.uid(`patient:${patient.identification}`),
      user_id: userId,
      identification_type: patient.identificationType,
      firstname: patient.firstname,
      middlename: patient.middlename,
      lastname: patient.lastname,
      secondlastname: patient.secondlastname,
      birth_date: patient.birthDate,
      location: patient.location,
      latitude: patient.latitude,
      longitude: patient.longitude
    }))
    state.patients[patient.key] = {
      id: row.id,
      userId: row.user_id,
      birthDate: patient.birthDate,
      fullName: `${patient.firstname} ${patient.middlename} ${patient.lastname} ${patient.secondlastname}`
    }

    const identifierType = patient.identificationType === 'ppt' ? 'foreign_id' : 'national_id'
    await ctx.ensure('patient_identifiers', { tenant_id: tenantId, type: identifierType, value: patient.identification }, () => ({
      id: ctx.uid(`patient_identifier:${patient.identification}`),
      patient_id: row.id
    }))

    const contacts = [
      { type: 'phone', value: patient.phone, primary: true },
      { type: 'address', value: patient.location, primary: false },
      ...(patient.portalEmail ? [{ type: 'email', value: patient.portalEmail, primary: false }] : [])
    ]
    for (const contact of contacts) {
      await ctx.ensure('patient_contacts', { tenant_id: tenantId, patient_id: row.id, type: contact.type, value: contact.value }, () => ({
        id: ctx.uid(`patient_contact:${patient.key}:${contact.type}`),
        is_primary: contact.primary
      }))
    }

    await ctx.ensureById('patient_location_history', `${patient.key}:current`, () => ({
      tenant_id: tenantId,
      patient_id: row.id,
      location: patient.location,
      latitude: patient.latitude,
      longitude: patient.longitude,
      updated_at: at(-400, '09:00')
    }))

    if (patient.payer) {
      const coverage = await ctx.ensure('insurance_coverages', { tenant_id: tenantId, provider_name: payerName(patient.payer), policy_number: patient.policyNumber }, () => ({
        id: ctx.uid(`coverage:${patient.key}`),
        patient_id: row.id,
        plan_name: patient.plan,
        valid_from: day(-500),
        valid_to: null,
        is_active: true,
        payer_id: state.payers[patient.payer]
      }))
      state.coverages[patient.key] = coverage.row.id
    }

    await ctx.ensureById('patient_emergency_contacts', `${patient.key}:primary`, () => ({
      tenant_id: tenantId,
      patient_id: row.id,
      full_name: patient.emergencyContact.name,
      relationship: patient.emergencyContact.relationship,
      phone: patient.emergencyContact.phone,
      is_primary: true
    }))
  }

  const p1 = state.patients.p1.id
  // Historial de domicilio: el paciente se mudó hace poco más de un año.
  await ctx.ensureById('patient_location_history', 'p1:previous', () => ({
    tenant_id: tenantId,
    patient_id: p1,
    location: 'Carrera 24 # 40-18, La Soledad, Bogotá',
    latitude: 4.630912,
    longitude: -74.074455,
    updated_at: at(-1500, '09:00')
  }))
  await ctx.ensureById('patient_emergency_contacts', 'p1:secondary', () => ({
    tenant_id: tenantId,
    patient_id: p1,
    full_name: 'Andrés Felipe Martínez Rojas',
    relationship: 'sibling',
    phone: '3105551203',
    email: 'andres.martinez@correo.test',
    is_primary: false
  }))
  await ctx.ensure('patient_identifiers', { tenant_id: tenantId, type: 'passport', value: 'AU738219' }, () => ({ id: ctx.uid('patient_identifier:p4:passport'), patient_id: state.patients.p4.id }))
}

function payerName(code: string): string {
  return (
    {
      'EPS-BA': 'EPS Bienestar Andino S.A.',
      'EPS-CS': 'EPS Comunitaria del Sur',
      'PREP-VP': 'Vida Plena Medicina Prepagada S.A.'
    } as Record<string, string>
  )[code]
}

/** Alergias con las mismas invariantes del AllergyService (NKA exclusiva, entered-in-error con motivo). */
export async function seedAllergies(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  const base = (key: PatientKey, recordedBy: string) => ({ tenant_id: tenantId, patient_id: state.patients[key].id, recorded_by: state.users[recordedBy] })

  await ctx.ensureById('patient_allergies', 'p1:penicilina', () => ({
    ...base('p1', 'physician1'),
    type: 'allergy',
    category: 'medication',
    substance: 'Penicilina',
    criticality: 'high',
    reaction_severity: 'severe',
    manifestations: ['Urticaria generalizada', 'Angioedema facial'],
    clinical_status: 'active',
    verification_status: 'confirmed',
    onset_date: '1996-06-01',
    notes: 'Reacción tras aplicación de penicilina benzatínica. Evitar betalactámicos.'
  }))
  await ctx.ensureById('patient_allergies', 'p2:nka', () => ({
    ...base('p2', 'nurse'),
    no_known_allergies: true,
    type: 'allergy',
    category: 'other',
    substance: NO_KNOWN_ALLERGIES_LABEL,
    criticality: 'unable-to-assess',
    manifestations: [],
    clinical_status: 'active',
    verification_status: 'confirmed'
  }))
  await ctx.ensureById('patient_allergies', 'p3:ibuprofeno', () => ({
    ...base('p3', 'physician2'),
    medication_id: state.medications.IBU400.id,
    type: 'intolerance',
    category: 'medication',
    substance: 'Ibuprofeno',
    criticality: 'low',
    reaction_severity: 'moderate',
    manifestations: ['Epigastralgia', 'Náuseas'],
    clinical_status: 'active',
    verification_status: 'confirmed',
    onset_date: '2019-03-10'
  }))
  await ctx.ensureById('patient_allergies', 'p4:mani', () => ({
    ...base('p4', 'physician1'),
    type: 'allergy',
    category: 'food',
    substance: 'Maní',
    criticality: 'high',
    reaction_severity: 'severe',
    manifestations: ['Edema labial', 'Sibilancias'],
    clinical_status: 'active',
    verification_status: 'confirmed',
    onset_date: '2005-08-15',
    notes: 'Porta autoinyector de epinefrina.'
  }))
  await ctx.ensureById('patient_allergies', 'p5:acaros', () => ({
    ...base('p5', 'physician1'),
    type: 'allergy',
    category: 'environment',
    substance: 'Ácaros del polvo doméstico',
    criticality: 'low',
    reaction_severity: 'mild',
    manifestations: ['Rinorrea', 'Estornudos'],
    clinical_status: 'active',
    verification_status: 'unconfirmed'
  }))
  await ctx.ensureById('patient_allergies', 'p7:nka', () => ({
    ...base('p7', 'headNurse'),
    no_known_allergies: true,
    type: 'allergy',
    category: 'other',
    substance: NO_KNOWN_ALLERGIES_LABEL,
    criticality: 'unable-to-assess',
    manifestations: [],
    clinical_status: 'active',
    verification_status: 'confirmed'
  }))
  // Registro erróneo anulado: no cuenta como alergia vigente.
  await ctx.ensureById('patient_allergies', 'p7:sulfas-error', () => ({
    ...base('p7', 'nurse'),
    type: 'allergy',
    category: 'medication',
    substance: 'Sulfonamidas',
    criticality: 'unable-to-assess',
    manifestations: [],
    clinical_status: 'inactive',
    verification_status: 'entered-in-error',
    error_reason: 'Registrada en la paciente equivocada; corresponde a otra historia clínica',
    entered_in_error_at: at(-2, '16:40'),
    entered_in_error_by: state.users.headNurse,
    updated_by: state.users.headNurse
  }))
}

/** Antecedentes clínicos versionados: el trigger crea la versión 1; las ediciones y anulaciones suben la versión. */
export async function seedBackgrounds(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  const records = [
    { key: 'p1:hta', patient: 'p1', by: 'physician1', type: 'patologico', description: 'Hipertensión arterial esencial', cie10: 'I10', onsetDate: '2015-04-01', status: 'activo', notes: 'Diagnosticada en tamizaje laboral.' },
    { key: 'p1:padre-iam', patient: 'p1', by: 'physician1', type: 'familiar', description: 'Infarto agudo de miocardio a los 58 años', cie10: 'I21', relationship: 'padre', status: 'activo' },
    { key: 'p1:tabaco', patient: 'p1', by: 'physician1', type: 'toxico', description: 'Tabaquismo activo', substance: 'tabaco', frequency: 'Diario', quantity: '5 cigarrillos al día (índice 10 paquetes/año)', status: 'activo' },
    { key: 'p2:dm2', patient: 'p2', by: 'physician1', type: 'patologico', description: 'Diabetes mellitus tipo 2', cie10: 'E11', onsetDate: '2021-09-01', status: 'activo' },
    { key: 'p2:colecistectomia', patient: 'p2', by: 'physician1', type: 'quirurgico', description: 'Colecistectomía laparoscópica', onsetDate: '2018-02-14', status: 'resuelto' },
    { key: 'p3:epoc', patient: 'p3', by: 'physician2', type: 'patologico', description: 'Enfermedad pulmonar obstructiva crónica GOLD 2', cie10: 'J44', onsetDate: '2016-05-01', status: 'activo' },
    { key: 'p3:exfumador', patient: 'p3', by: 'physician2', type: 'toxico', description: 'Exfumador desde 2016', substance: 'tabaco', frequency: 'Suspendido', quantity: 'Índice 40 paquetes/año', status: 'inactivo' },
    { key: 'p3:influenza', patient: 'p3', by: 'nurse', type: 'inmunologico', description: 'Vacuna contra influenza estacional', onsetDate: day(-200), status: 'activo' },
    {
      key: 'p4:go', patient: 'p4', by: 'physician1', type: 'gineco_obstetrico', description: 'Primigestante, embarazo en curso', status: 'activo',
      obstetric: { gestaciones: 1, partos: 0, cesareas: 0, abortos: 0, vivos: 0, fum: day(-150), menarquia: 12, ciclos: 'Regulares 28x4' }
    },
    { key: 'p5:asma-familiar', patient: 'p5', by: 'physician1', type: 'familiar', description: 'Asma bronquial', cie10: 'J45', relationship: 'madre', status: 'activo' },
    { key: 'p6:fractura-previa', patient: 'p6', by: 'physician3', type: 'traumatico', description: 'Fractura de clavícula derecha tratada ortopédicamente', onsetDate: '2010-07-20', status: 'resuelto' },
    { key: 'p7:transfusion', patient: 'p7', by: 'physician2', type: 'transfusional', description: 'Transfusión de 2 unidades de glóbulos rojos sin reacciones', onsetDate: '2012-11-03', status: 'resuelto' },
    { key: 'p7:asma-error', patient: 'p7', by: 'nurse', type: 'patologico', description: 'Asma bronquial', cie10: 'J45', status: 'activo' }
  ]
  for (const record of records) {
    const { row, created } = await ctx.ensureById('patient_backgrounds', record.key, () => ({
      tenant_id: tenantId,
      patient_id: state.patients[record.patient as PatientKey].id,
      type: record.type,
      description: record.description,
      cie10_code: record.cie10 ?? null,
      onset_date: record.onsetDate ?? null,
      status: record.status,
      relationship: record.relationship ?? null,
      substance: record.substance ?? null,
      frequency: record.frequency ?? null,
      quantity: record.quantity ?? null,
      obstetric_data: record.obstetric ?? null,
      notes: record.notes ?? null,
      recorded_by: state.users[record.by]
    }))
    if (!created) continue
    if (record.key === 'p1:hta') {
      // Edición permitida (solo estado/notas) → versión 2.
      await ctx.query(
        'UPDATE "patient_backgrounds" SET "notes" = $1, "version" = "version" + 1, "updated_by" = $2, "updated_at" = now() WHERE "id" = $3',
        ['Diagnosticada en tamizaje laboral. En manejo con losartán; metas de PA < 130/80.', state.users.physician1, row.id]
      )
    }
    if (record.key === 'p7:asma-error') {
      // Anulación con motivo → versión 2 de tipo 'void'; el registro queda inmutable.
      await ctx.query(
        'UPDATE "patient_backgrounds" SET "status" = $1, "voided_at" = now(), "voided_by" = $2, "void_reason" = $3, "version" = "version" + 1, "updated_at" = now() WHERE "id" = $4',
        ['inactivo', state.users.physician2, 'Antecedente no confirmado por la paciente ni por espirometría; registrado por error', row.id]
      )
    }
  }
}
