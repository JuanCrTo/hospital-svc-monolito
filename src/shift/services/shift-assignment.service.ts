import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource, EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { SHIFT_ASSIGNMENT_STATUSES, ShiftAssignmentStatus } from '../constants/shift.constants'
import { CreateShiftAssignmentRequestDto, ShiftAssignmentQueryRequestDto } from '../dto/request/shift-assignment-request.dto'
import { ShiftActor, ShiftAssignmentView } from '../interfaces/shift.interface'
import { mapAssignment } from '../mapper/shift.mapper'
import { ASSIGNMENT_COLUMNS, assertDate, facilityTimezone, lockEmployees, rowsOf } from '../utils/shift.util'

const SELECT_VIEW = `SELECT ${ASSIGNMENT_COLUMNS},
    e."first_name" || ' ' || e."last_name" AS employee_name, e."employee_code", t."code" AS template_code, t."name" AS template_name,
    EXISTS (SELECT 1 FROM "shift_periods" p WHERE p."tenant_id" = a."tenant_id" AND p."facility_id" = a."facility_id" AND p."status" = 'published'
            AND a."shift_date" BETWEEN p."period_start" AND p."period_end" AND (p."department_id" IS NULL OR p."department_id" IS NOT DISTINCT FROM a."department_id")) AS published
  FROM "shift_assignments" a
  JOIN "employees" e ON e."id" = a."employee_id"
  JOIN "shift_templates" t ON t."id" = a."template_id"`

type Transition = { to: ShiftAssignmentStatus; from: ShiftAssignmentStatus[]; set: string }

const TRANSITIONS: Record<'confirm' | 'complete' | 'absent' | 'cancel', Transition> = {
  confirm: { to: 'confirmed', from: ['planned'], set: `"status" = 'confirmed', "confirmed_at" = now()` },
  complete: { to: 'completed', from: ['confirmed'], set: `"status" = 'completed'` },
  absent: { to: 'absent', from: ['confirmed'], set: `"status" = 'absent'` },
  cancel: {
    to: 'cancelled',
    from: ['planned', 'confirmed'],
    set: `"status" = 'cancelled', "canceled_at" = now(), "canceled_by" = $4, "cancellation_reason" = $5`
  }
}

/**
 * Programación de turnos. La BD hace cumplir lo crítico (cruces, descanso, tope semanal, novedades, estados, periodo publicado);
 * aquí se resuelven el contexto (sede activa), la zona horaria de la sede y los mensajes. Cada cambio de estado es una escritura
 * condicionada al estado leído (`UPDATE … WHERE status = ANY(...)`) y se audita en la misma transacción.
 */
@Injectable()
export class ShiftAssignmentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async create(dto: CreateShiftAssignmentRequestDto, actor: ShiftActor): Promise<ShiftAssignmentView> {
    const facilityId = this.requireFacility(actor)
    assertDate(dto.shiftDate, 'shiftDate')
    return this.auditService.audited(
      async manager => {
        const tz = await facilityTimezone(manager, actor.tenantId, facilityId)
        if (!tz) throw new NotFoundException('Facility not found')
        const [today] = rowsOf<{ today: string }>(await manager.query(`SELECT to_char((now() AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS today`, [tz]))
        if (dto.shiftDate < today.today) throw new BadRequestException('Shifts cannot be scheduled in the past')
        const employee = rowsOf(
          await manager.query('SELECT 1 FROM "employees" WHERE "id" = $1 AND "tenant_id" = $2', [dto.employeeId, actor.tenantId])
        )
        if (!employee.length) throw new NotFoundException('Employee not found')
        const template = rowsOf(
          await manager.query(
            `SELECT "status" FROM "shift_templates" WHERE "id" = $1 AND "tenant_id" = $2 AND ("facility_id" IS NULL OR "facility_id" = $3)`,
            [dto.templateId, actor.tenantId, facilityId]
          )
        )
        if (!template.length) throw new NotFoundException('Shift template not found')
        if (template[0].status !== 'active') throw new ConflictException('Shift template is inactive')
        if (dto.departmentId) {
          const department = rowsOf(
            await manager.query('SELECT 1 FROM "departments" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3', [
              dto.departmentId,
              actor.tenantId,
              facilityId
            ])
          )
          if (!department.length) throw new NotFoundException('Department not found in this facility')
        }
        await lockEmployees(manager, [dto.employeeId])
        // starts_at / ends_at los deriva el trigger de la BD (zona de la sede); no se envían.
        const inserted = rowsOf<{ id: string }>(
          await manager.query(
            `INSERT INTO "shift_assignments" ("tenant_id","facility_id","department_id","employee_id","template_id","shift_date","notes","created_by")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING "id"`,
            [
              actor.tenantId,
              facilityId,
              dto.departmentId ?? null,
              dto.employeeId,
              dto.templateId,
              dto.shiftDate,
              dto.notes?.trim() ?? null,
              actor.userId
            ]
          )
        )
        return this.loadView(manager, inserted[0].id, actor.tenantId)
      },
      shift => ({
        action: 'CREATE',
        resourceType: 'shift_assignment',
        resourceId: shift.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId,
        afterSummary: {
          employeeId: shift.employeeId,
          templateId: shift.templateId,
          shiftDate: shift.shiftDate,
          startsAt: shift.startsAt,
          endsAt: shift.endsAt
        }
      })
    )
  }

  async list(query: ShiftAssignmentQueryRequestDto, actor: ShiftActor): Promise<ShiftAssignmentView[]> {
    const facilityId = this.requireFacility(actor)
    if (query.from) assertDate(query.from, 'from')
    if (query.to) assertDate(query.to, 'to')
    if (query.status && !(SHIFT_ASSIGNMENT_STATUSES as readonly string[]).includes(query.status)) throw new BadRequestException('Invalid status')
    const rows = rowsOf(
      await this.dataSource.query(
        `${SELECT_VIEW}
         WHERE a."tenant_id" = $1 AND a."facility_id" = $2
           AND ($3::date IS NULL OR a."shift_date" >= $3) AND ($4::date IS NULL OR a."shift_date" <= $4)
           AND ($5::uuid IS NULL OR a."employee_id" = $5) AND ($6::uuid IS NULL OR a."department_id" = $6) AND ($7::text IS NULL OR a."status" = $7)
         ORDER BY a."starts_at", e."last_name" LIMIT 1000`,
        [actor.tenantId, facilityId, query.from ?? null, query.to ?? null, query.employeeId ?? null, query.departmentId ?? null, query.status ?? null]
      )
    )
    return rows.map(mapAssignment)
  }

  /** Turnos del propio empleado (vinculado al usuario), en todas las sedes del hospital. */
  async mine(actor: ShiftActor, from?: string, to?: string): Promise<ShiftAssignmentView[]> {
    if (from) assertDate(from, 'from')
    if (to) assertDate(to, 'to')
    const rows = rowsOf(
      await this.dataSource.query(
        `${SELECT_VIEW}
         WHERE a."tenant_id" = $1 AND e."user_id" = $2 AND ($3::date IS NULL OR a."shift_date" >= $3) AND ($4::date IS NULL OR a."shift_date" <= $4)
         ORDER BY a."starts_at" LIMIT 1000`,
        [actor.tenantId, actor.userId, from ?? null, to ?? null]
      )
    )
    return rows.map(mapAssignment)
  }

  async findById(id: string, actor: ShiftActor): Promise<ShiftAssignmentView> {
    const rows = rowsOf(
      await this.dataSource.query(`${SELECT_VIEW} WHERE a."id" = $1 AND a."tenant_id" = $2 AND a."facility_id" = $3`, [
        id,
        actor.tenantId,
        this.requireFacility(actor)
      ])
    )
    if (!rows[0]) throw new NotFoundException('Shift not found')
    return mapAssignment(rows[0])
  }

  confirm(id: string, actor: ShiftActor) {
    return this.transition(id, 'confirm', actor)
  }
  complete(id: string, actor: ShiftActor) {
    return this.transition(id, 'complete', actor)
  }
  markAbsent(id: string, actor: ShiftActor) {
    return this.transition(id, 'absent', actor)
  }
  cancel(id: string, reason: string, actor: ShiftActor) {
    if (!reason?.trim()) throw new BadRequestException('A cancellation requires a reason')
    return this.transition(id, 'cancel', actor, reason.trim())
  }

  private async transition(id: string, kind: keyof typeof TRANSITIONS, actor: ShiftActor, reason?: string): Promise<ShiftAssignmentView> {
    const facilityId = this.requireFacility(actor)
    const rule = TRANSITIONS[kind]
    return this.auditService
      .audited(
        async manager => {
          const params: unknown[] = [id, actor.tenantId, facilityId, ...(kind === 'cancel' ? [actor.userId, reason] : [])]
          const sql = `UPDATE "shift_assignments" a SET ${rule.set}, "updated_at" = now()
          WHERE a."id" = $1 AND a."tenant_id" = $2 AND a."facility_id" = $3 AND a."status" = ANY('{${rule.from.join(',')}}'::text[]) RETURNING a."status"`
          const updated = rowsOf(await manager.query(sql, params))
          if (!updated.length) {
            const current = rowsOf(
              await manager.query('SELECT "status" FROM "shift_assignments" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3', [
                id,
                actor.tenantId,
                facilityId
              ])
            )
            if (!current.length) throw new NotFoundException('Shift not found')
            throw new ConflictException(`Shift is ${current[0].status}; it cannot move to ${rule.to}`)
          }
          return { shift: await this.loadView(manager, id, actor.tenantId), from: rule.from }
        },
        ({ shift }) => ({
          action: 'STATE_CHANGE',
          resourceType: 'shift_assignment',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId,
          beforeSummary: { allowedFrom: rule.from },
          afterSummary: { status: shift.status, employeeId: shift.employeeId, ...(reason ? { reason } : {}) }
        })
      )
      .then(result => result.shift)
  }

  private async loadView(manager: EntityManager, id: string, tenantId: string): Promise<ShiftAssignmentView> {
    const rows = rowsOf(await manager.query(`${SELECT_VIEW} WHERE a."id" = $1 AND a."tenant_id" = $2`, [id, tenantId]))
    return mapAssignment(rows[0])
  }

  private requireFacility(actor: ShiftActor): string {
    if (!actor.facilityId) throw new ForbiddenException('Facility context required')
    return actor.facilityId
  }
}
