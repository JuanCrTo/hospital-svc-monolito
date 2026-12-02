import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Brackets, DataSource, EntityManager, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { isUniqueViolation } from 'src/common/utils/db-error.util'
import { Facility } from 'src/facility/model/facility.entity'
import { IamAccessService } from 'src/iam/iam-access.service'
import { Department } from 'src/iam/model/department.entity'
import { Membership } from 'src/iam/model/membership.entity'
import { RefreshTokenService } from 'src/iam/refresh-token.service'
import { ROLE_TEMPLATES } from 'src/iam/role-templates/role-templates.constants'
import {
  EMPLOYEE_CODE_PADDING,
  EMPLOYEE_CODE_PREFIX,
  EMPLOYEE_LICENSE_EXPIRY_WINDOW_DAYS,
  EMPLOYEE_NOVELTY_STATUS,
  EMPLOYEE_PERIOD_NOVELTIES,
  EMPLOYEE_PERMISSIONS,
  EMPLOYEE_SEQUENCE_PERIOD,
  EMPLOYEE_SEQUENCE_SCOPE,
  EmployeeStatus
} from '../constants/employee.constants'
import { CreateEmployeeRequestDto, UpdateEmployeeRequestDto } from '../dto/request/create-employee-request.dto'
import { CreateEmployeeNoveltyRequestDto } from '../dto/request/employee-novelty-request.dto'
import { EmployeeResponseDto } from '../dto/response/employee-response.dto'
import { EmployeeCountItemDto, EmployeeSummaryResponseDto } from '../dto/response/employee-summary-response.dto'
import { EmployeeActor, EmployeeFilters } from '../interfaces/employee.interface'
import { mapEmployeeToDto } from '../mapper/employee-response.mapper'
import { EmployeeNovelty } from '../model/employee-novelty.entity'
import { Employee } from '../model/employee.entity'

// Mismo patrón UPSERT que SequenceService; SequenceScope no incluye 'employee'
const NEXT_EMPLOYEE_CODE_SQL = `
  INSERT INTO "tenant_sequences" ("tenant_id", "scope", "period", "last_value")
  VALUES ($1, $2, $3, 1)
  ON CONFLICT ("tenant_id", "scope", "period")
  DO UPDATE SET "last_value" = "tenant_sequences"."last_value" + 1, "updated_at" = now()
  RETURNING "last_value"
`

const POSITION_CODES = new Set(ROLE_TEMPLATES.map(template => template.code))

@Injectable()
export class EmployeeService {
  constructor(
    @InjectRepository(Employee)
    private readonly employeeRepository: Repository<Employee>,
    @InjectRepository(EmployeeNovelty)
    private readonly noveltyRepository: Repository<EmployeeNovelty>,
    @InjectRepository(Department)
    private readonly departmentRepository: Repository<Department>,
    @InjectRepository(Facility)
    private readonly facilityRepository: Repository<Facility>,
    @InjectRepository(Membership)
    private readonly membershipRepository: Repository<Membership>,
    private readonly iamAccessService: IamAccessService,
    private readonly refreshTokenService: RefreshTokenService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async create(dto: CreateEmployeeRequestDto, actor: EmployeeActor): Promise<EmployeeResponseDto> {
    this.assertPositionCode(dto.positionCode)
    await this.assertDepartment(dto.departmentId, actor)
    await this.assertFacility(dto.primaryFacilityId, actor)
    if (dto.userId) await this.assertLinkableUser(dto.userId, actor)
    this.assertDates(dto.birthDate, dto.hireDate)

    const saved = await this.withUniqueGuard(() =>
      this.dataSource.transaction(async manager => {
        const employeeCode = await this.nextCode(manager, actor.tenantId)
        const repository = manager.getRepository(Employee)
        const created = await repository.save(
          repository.create({
            tenantId: actor.tenantId,
            userId: dto.userId ?? null,
            employeeCode,
            documentType: dto.documentType,
            documentNumber: dto.documentNumber.trim(),
            firstName: dto.firstName.trim(),
            lastName: dto.lastName.trim(),
            birthDate: dto.birthDate ?? null,
            sex: dto.sex ?? null,
            phone: dto.phone ?? null,
            personalEmail: dto.personalEmail?.toLowerCase() ?? null,
            address: dto.address ?? null,
            emergencyContactName: dto.emergencyContactName ?? null,
            emergencyContactPhone: dto.emergencyContactPhone ?? null,
            emergencyContactRelationship: dto.emergencyContactRelationship ?? null,
            positionTitle: dto.positionTitle.trim(),
            positionCode: dto.positionCode ?? null,
            departmentId: dto.departmentId ?? null,
            primaryFacilityId: dto.primaryFacilityId ?? null,
            contractType: dto.contractType,
            hireDate: dto.hireDate,
            workSchedule: dto.workSchedule,
            baseSalary: dto.baseSalary ?? null,
            status: 'activo',
            profession: dto.profession ?? null,
            professionalLicenseNumber: dto.professionalLicenseNumber ?? null,
            professionalLicenseExpiresAt: dto.professionalLicenseExpiresAt ?? null,
            createdBy: actor.userId
          })
        )
        await this.audit(
          'CREATE',
          created.id,
          actor,
          { afterSummary: { employeeCode: created.employeeCode, contractType: created.contractType, linkedUser: !!created.userId } },
          manager
        )
        return created
      })
    )

    return this.findById(saved.id, actor, false)
  }

  async update(id: string, dto: UpdateEmployeeRequestDto, actor: EmployeeActor): Promise<EmployeeResponseDto> {
    const employee = await this.getOrFail(id, actor)
    if (employee.status === 'retirado') throw new ConflictException('Retired employee cannot be edited')
    this.assertDates(dto.birthDate ?? employee.birthDate, dto.hireDate ?? employee.hireDate)

    const fields = Object.keys(dto).filter(key => dto[key as keyof UpdateEmployeeRequestDto] !== undefined)
    for (const key of fields) {
      ;(employee as unknown as Record<string, unknown>)[key] = dto[key as keyof UpdateEmployeeRequestDto]
    }
    if (dto.personalEmail) employee.personalEmail = dto.personalEmail.toLowerCase()
    await this.withUniqueGuard(() =>
      this.dataSource.transaction(async manager => {
        await manager.withRepository(this.employeeRepository).save(employee)
        await this.audit('UPDATE', employee.id, actor, { afterSummary: { fields } }, manager)
      })
    )
    return this.findById(id, actor, false)
  }

  async list(filters: EmployeeFilters, actor: EmployeeActor): Promise<EmployeeResponseDto[]> {
    const query = this.employeeRepository
      .createQueryBuilder('employee')
      .leftJoinAndSelect('employee.department', 'department')
      .leftJoinAndSelect('employee.primaryFacility', 'facility')
      .where('employee.tenant_id = :tenantId', { tenantId: actor.tenantId })
    if (filters.status) query.andWhere('employee.status = :status', { status: filters.status })
    if (filters.departmentId) query.andWhere('employee.department_id = :departmentId', { departmentId: filters.departmentId })
    if (filters.facilityId) query.andWhere('employee.primary_facility_id = :facilityId', { facilityId: filters.facilityId })
    if (filters.contractType) query.andWhere('employee.contract_type = :contractType', { contractType: filters.contractType })
    if (filters.search?.trim()) {
      const term = `%${filters.search.trim().replace(/[%_\\]/g, '\\$&')}%`
      query.andWhere(
        new Brackets(qb =>
          qb
            .where("(employee.first_name || ' ' || employee.last_name) ILIKE :term", { term })
            .orWhere('employee.document_number ILIKE :term', { term })
            .orWhere('employee.employee_code ILIKE :term', { term })
        )
      )
    }
    const items = await query.orderBy('employee.last_name', 'ASC').addOrderBy('employee.first_name', 'ASC').getMany()
    const includeSalary = await this.canSeeSalary(actor)

    await this.audit('READ', null, actor, { afterSummary: { filters: { ...filters }, count: items.length } })
    return items.map(item => mapEmployeeToDto(item, { includeSalary }))
  }

  async findById(id: string, actor: EmployeeActor, audit = true): Promise<EmployeeResponseDto> {
    const employee = await this.getOrFail(id, actor, true)
    const includeSalary = await this.canSeeSalary(actor)
    if (audit) await this.audit('READ', employee.id, actor)
    return mapEmployeeToDto(employee, { includeSalary })
  }

  /** Ficha propia del usuario autenticado (sin salario ni historial). */
  async findMine(actor: EmployeeActor): Promise<EmployeeResponseDto> {
    const employee = await this.employeeRepository.findOne({
      where: { tenantId: actor.tenantId, userId: actor.userId },
      relations: { department: true, primaryFacility: true }
    })
    if (!employee) throw new NotFoundException('No employee record linked to the current user')
    await this.audit('READ', employee.id, actor, { afterSummary: { self: true } })
    return mapEmployeeToDto(employee, { includeSalary: false })
  }

  async registerNovelty(id: string, dto: CreateEmployeeNoveltyRequestDto, actor: EmployeeActor): Promise<EmployeeResponseDto> {
    const current = await this.getOrFail(id, actor)
    if (current.status === 'retirado') throw new ConflictException('Retired employee cannot receive new novelties')
    await this.validateNovelty(dto, current, actor)

    let revokedUserId: string | null = null
    await this.dataSource.transaction(async manager => {
      // Bloquea la ficha para serializar novedades concurrentes
      const employee = await manager
        .getRepository(Employee)
        .createQueryBuilder('employee')
        .setLock('pessimistic_write')
        .where('employee.id = :id AND employee.tenant_id = :tenantId', { id, tenantId: actor.tenantId })
        .getOne()
      if (!employee) throw new NotFoundException('Employee not found')
      if (employee.status === 'retirado') throw new ConflictException('Retired employee cannot receive new novelties')

      const previousStatus = employee.status
      const { previousValue, newValue } = this.applyNovelty(employee, dto)
      const newStatus: EmployeeStatus = EMPLOYEE_NOVELTY_STATUS[dto.type] ?? previousStatus
      employee.status = newStatus
      await manager.getRepository(Employee).save(employee)

      if (dto.type === 'retiro' && employee.userId) {
        // Desactiva el acceso en este tenant e invalida permisos cacheados
        await manager
          .getRepository(Membership)
          .createQueryBuilder()
          .update()
          .set({ status: 'revoked', permissionsVersion: () => '"permissions_version" + 1' })
          .where('user_id = :userId AND tenant_id = :tenantId', { userId: employee.userId, tenantId: actor.tenantId })
          .execute()
        revokedUserId = employee.userId
      }

      const repository = manager.getRepository(EmployeeNovelty)
      const created = await repository.save(
        repository.create({
          tenantId: actor.tenantId,
          employeeId: employee.id,
          type: dto.type,
          leaveType: dto.type === 'licencia' ? (dto.leaveType ?? null) : null,
          startDate: dto.startDate ?? null,
          endDate: dto.endDate ?? null,
          previousStatus,
          newStatus,
          previousValue,
          newValue,
          reason: dto.reason ?? null,
          createdBy: actor.userId
        })
      )
      // Retiro: las sesiones se cierran en la misma transacción que la revocación del acceso.
      if (revokedUserId) await this.refreshTokenService.revokeForUserTenant(revokedUserId, actor.tenantId, manager)
      await this.audit(
        'CREATE',
        created.id,
        actor,
        {
          resourceType: 'employee_novelty',
          beforeSummary: { status: created.previousStatus },
          afterSummary: { employeeId: id, type: created.type, status: created.newStatus, accessRevoked: !!revokedUserId }
        },
        manager
      )
      return created
    })
    return this.findById(id, actor, false)
  }

  async linkUser(id: string, userId: string, actor: EmployeeActor): Promise<EmployeeResponseDto> {
    const employee = await this.getOrFail(id, actor)
    if (employee.status === 'retirado') throw new ConflictException('Retired employee cannot be linked')
    if (employee.userId === userId) return this.findById(id, actor, false)
    if (employee.userId) throw new ConflictException('Employee is already linked to a user; unlink first')
    await this.assertLinkableUser(userId, actor)

    employee.userId = userId
    await this.withUniqueGuard(() =>
      this.dataSource.transaction(async manager => {
        await manager.withRepository(this.employeeRepository).save(employee)
        await this.audit('UPDATE', employee.id, actor, { afterSummary: { linkedUserId: userId } }, manager)
      })
    )
    return this.findById(id, actor, false)
  }

  async unlinkUser(id: string, actor: EmployeeActor): Promise<EmployeeResponseDto> {
    const employee = await this.getOrFail(id, actor)
    if (!employee.userId) throw new ConflictException('Employee is not linked to a user')
    const previous = employee.userId
    employee.userId = null
    await this.dataSource.transaction(async manager => {
      await manager.withRepository(this.employeeRepository).save(employee)
      await this.audit('UPDATE', employee.id, actor, { beforeSummary: { linkedUserId: previous }, afterSummary: { linkedUserId: null } }, manager)
    })
    return this.findById(id, actor, false)
  }

  async summary(actor: EmployeeActor): Promise<EmployeeSummaryResponseDto> {
    const tenantId = actor.tenantId
    const today = new Date().toISOString().slice(0, 10)
    const limit = new Date(Date.now() + EMPLOYEE_LICENSE_EXPIRY_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10)

    const byStatus: Array<{ key: string; count: string }> = await this.employeeRepository
      .createQueryBuilder('employee')
      .select('employee.status', 'key')
      .addSelect('COUNT(*)', 'count')
      .where('employee.tenant_id = :tenantId', { tenantId })
      .groupBy('employee.status')
      .getRawMany()

    const byDepartment: Array<{ key: string | null; label: string | null; count: string }> = await this.employeeRepository
      .createQueryBuilder('employee')
      .leftJoin('employee.department', 'department')
      .select('employee.department_id', 'key')
      .addSelect('department.name', 'label')
      .addSelect('COUNT(*)', 'count')
      .where('employee.tenant_id = :tenantId', { tenantId })
      .andWhere("employee.status <> 'retirado'")
      .groupBy('employee.department_id')
      .addGroupBy('department.name')
      .getRawMany()

    const byContractType: Array<{ key: string; count: string }> = await this.employeeRepository
      .createQueryBuilder('employee')
      .select('employee.contract_type', 'key')
      .addSelect('COUNT(*)', 'count')
      .where('employee.tenant_id = :tenantId', { tenantId })
      .andWhere("employee.status <> 'retirado'")
      .groupBy('employee.contract_type')
      .getRawMany()

    // Última novedad de licencia/vacaciones de empleados actualmente en ese estado y vigente hoy
    const absences = await this.noveltyRepository
      .createQueryBuilder('novelty')
      .innerJoinAndSelect('novelty.employee', 'employee')
      .where('novelty.tenant_id = :tenantId', { tenantId })
      .andWhere("novelty.type IN ('licencia', 'vacaciones')")
      .andWhere("employee.status IN ('en_licencia', 'vacaciones')")
      .andWhere('novelty.start_date <= :today', { today })
      .andWhere('(novelty.end_date IS NULL OR novelty.end_date >= :today)', { today })
      .orderBy('novelty.start_date', 'ASC')
      .getMany()

    const expiring = await this.employeeRepository
      .createQueryBuilder('employee')
      .where('employee.tenant_id = :tenantId', { tenantId })
      .andWhere("employee.status <> 'retirado'")
      .andWhere('employee.professional_license_expires_at BETWEEN :today AND :limit', { today, limit })
      .orderBy('employee.professional_license_expires_at', 'ASC')
      .getMany()

    const toItems = (rows: Array<{ key: string | null; label?: string | null; count: string }>): EmployeeCountItemDto[] =>
      rows.map(row => ({ key: row.key, label: row.label ?? row.key, count: Number(row.count) }))

    await this.audit('READ', null, actor, { afterSummary: { summary: true } })
    return {
      total: byStatus.reduce((acc, row) => acc + Number(row.count), 0),
      byStatus: toItems(byStatus),
      byDepartment: toItems(byDepartment),
      byContractType: toItems(byContractType),
      currentAbsences: absences.map(novelty => ({
        employeeId: novelty.employeeId,
        employeeCode: novelty.employee.employeeCode,
        fullName: `${novelty.employee.firstName} ${novelty.employee.lastName}`,
        type: novelty.type,
        leaveType: novelty.leaveType,
        startDate: novelty.startDate,
        endDate: novelty.endDate
      })),
      expiringLicenses: expiring.map(employee => ({
        employeeId: employee.id,
        employeeCode: employee.employeeCode,
        fullName: `${employee.firstName} ${employee.lastName}`,
        profession: employee.profession,
        professionalLicenseNumber: employee.professionalLicenseNumber,
        professionalLicenseExpiresAt: employee.professionalLicenseExpiresAt as string
      }))
    }
  }

  // ── Reglas de novedades ─────────────────────────────────────────────────

  private async validateNovelty(dto: CreateEmployeeNoveltyRequestDto, employee: Employee, actor: EmployeeActor): Promise<void> {
    if (EMPLOYEE_PERIOD_NOVELTIES.includes(dto.type)) {
      if (!dto.startDate) throw new BadRequestException(`startDate is required for ${dto.type}`)
      if (dto.endDate && dto.endDate < dto.startDate) throw new BadRequestException('endDate must be on or after startDate')
      if (dto.type === 'vacaciones' && !dto.endDate) throw new BadRequestException('endDate is required for vacaciones')
    }
    switch (dto.type) {
      case 'cambio_cargo':
        if (!dto.positionTitle) throw new BadRequestException('positionTitle is required for cambio_cargo')
        this.assertPositionCode(dto.positionCode)
        break
      case 'cambio_departamento':
        if (!dto.departmentId) throw new BadRequestException('departmentId is required for cambio_departamento')
        await this.assertDepartment(dto.departmentId, actor)
        break
      case 'cambio_sede':
        if (!dto.primaryFacilityId) throw new BadRequestException('primaryFacilityId is required for cambio_sede')
        await this.assertFacility(dto.primaryFacilityId, actor)
        break
      case 'cambio_salario':
        if (dto.baseSalary === undefined) throw new BadRequestException('baseSalary is required for cambio_salario')
        break
      case 'licencia':
        if (!dto.leaveType) throw new BadRequestException('leaveType is required for licencia')
        break
      case 'suspension':
        if (!dto.reason) throw new BadRequestException('reason is required for suspension')
        break
      case 'reintegro':
        if (employee.status === 'activo') throw new ConflictException('Employee is already active')
        break
      case 'retiro':
        if (!dto.reason) throw new BadRequestException('reason is required for retiro')
        if (dto.startDate && dto.startDate < employee.hireDate) throw new BadRequestException('Termination date cannot precede hire date')
        break
    }
    if (['licencia', 'vacaciones', 'suspension'].includes(dto.type) && employee.status !== 'activo') {
      throw new ConflictException(`Employee in status ${employee.status} must be reinstated first`)
    }
  }

  /** Aplica la novedad sobre la ficha y devuelve los valores antes/después. */
  private applyNovelty(
    employee: Employee,
    dto: CreateEmployeeNoveltyRequestDto
  ): { previousValue: Record<string, unknown> | null; newValue: Record<string, unknown> | null } {
    switch (dto.type) {
      case 'cambio_cargo': {
        const previousValue = { positionTitle: employee.positionTitle, positionCode: employee.positionCode }
        employee.positionTitle = dto.positionTitle as string
        employee.positionCode = dto.positionCode ?? null
        return { previousValue, newValue: { positionTitle: employee.positionTitle, positionCode: employee.positionCode } }
      }
      case 'cambio_departamento': {
        const previousValue = { departmentId: employee.departmentId }
        employee.departmentId = dto.departmentId as string
        return { previousValue, newValue: { departmentId: employee.departmentId } }
      }
      case 'cambio_sede': {
        const previousValue = { primaryFacilityId: employee.primaryFacilityId }
        employee.primaryFacilityId = dto.primaryFacilityId as string
        return { previousValue, newValue: { primaryFacilityId: employee.primaryFacilityId } }
      }
      case 'cambio_salario': {
        const previousValue = { baseSalary: employee.baseSalary }
        employee.baseSalary = dto.baseSalary as number
        return { previousValue, newValue: { baseSalary: employee.baseSalary } }
      }
      case 'retiro': {
        employee.terminationDate = dto.startDate ?? new Date().toISOString().slice(0, 10)
        employee.terminationReason = dto.reason ?? null
        return { previousValue: null, newValue: { terminationDate: employee.terminationDate } }
      }
      default:
        return { previousValue: null, newValue: null }
    }
  }

  // ── Validaciones de pertenencia al tenant ───────────────────────────────

  private assertPositionCode(code?: string | null): void {
    if (code && !POSITION_CODES.has(code)) throw new BadRequestException(`Unknown positionCode ${code}`)
  }

  private async assertDepartment(departmentId: string | undefined, actor: EmployeeActor): Promise<void> {
    if (!departmentId) return
    const exists = await this.departmentRepository.exists({ where: { id: departmentId, tenantId: actor.tenantId } })
    if (!exists) throw new BadRequestException('Department not found in tenant')
  }

  private async assertFacility(facilityId: string | undefined, actor: EmployeeActor): Promise<void> {
    if (!facilityId) return
    const exists = await this.facilityRepository.exists({ where: { id: facilityId, tenantId: actor.tenantId } })
    if (!exists) throw new BadRequestException('Facility not found in tenant')
  }

  private async assertLinkableUser(userId: string, actor: EmployeeActor): Promise<void> {
    const membership = await this.membershipRepository.findOne({ where: { userId, tenantId: actor.tenantId } })
    if (!membership || membership.status !== 'active') throw new BadRequestException('User has no active membership in tenant')
    const linked = await this.employeeRepository.exists({ where: { userId, tenantId: actor.tenantId } })
    if (linked) throw new ConflictException('User is already linked to another employee')
  }

  private assertDates(birthDate: string | null | undefined, hireDate: string): void {
    if (birthDate && birthDate >= hireDate) throw new BadRequestException('birthDate must precede hireDate')
  }

  // ── Utilidades ──────────────────────────────────────────────────────────

  private async canSeeSalary(actor: EmployeeActor): Promise<boolean> {
    const access = await this.iamAccessService.resolve(actor.userId, actor.tenantId, actor.facilityId)
    return !!access?.permissions.has(EMPLOYEE_PERMISSIONS.WRITE)
  }

  private async getOrFail(id: string, actor: EmployeeActor, withRelations = false): Promise<Employee> {
    const employee = await this.employeeRepository.findOne({
      where: { id, tenantId: actor.tenantId },
      relations: withRelations ? { department: true, primaryFacility: true, novelties: true } : undefined
    })
    if (!employee) throw new NotFoundException('Employee not found')
    return employee
  }

  private async nextCode(manager: EntityManager, tenantId: string): Promise<string> {
    const rows: Array<{ last_value: number | string }> = await manager.query(NEXT_EMPLOYEE_CODE_SQL, [
      tenantId,
      EMPLOYEE_SEQUENCE_SCOPE,
      EMPLOYEE_SEQUENCE_PERIOD
    ])
    return `${EMPLOYEE_CODE_PREFIX}-${String(Number(rows[0].last_value)).padStart(EMPLOYEE_CODE_PADDING, '0')}`
  }

  private async withUniqueGuard<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation()
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Employee document, code or user link already exists in tenant')
      throw error
    }
  }

  private async audit(
    action: 'CREATE' | 'UPDATE' | 'READ',
    resourceId: string | null,
    actor: EmployeeActor,
    extra: { resourceType?: string; beforeSummary?: Record<string, unknown>; afterSummary?: Record<string, unknown> } = {},
    manager?: EntityManager
  ): Promise<void> {
    await this.auditService.record(
      {
        action,
        resourceType: extra.resourceType ?? 'employee',
        resourceId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: extra.beforeSummary ?? null,
        afterSummary: extra.afterSummary ?? null
      },
      manager
    )
  }

  static assertTenant(ctx: { tenantId: string | null }): string {
    if (!ctx.tenantId) throw new ForbiddenException('Tenant context required')
    return ctx.tenantId
  }
}
