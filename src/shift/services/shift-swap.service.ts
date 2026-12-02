import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource, EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { ProposeShiftSwapRequestDto } from '../dto/request/shift-swap-request.dto'
import { ShiftActor, ShiftSwapView } from '../interfaces/shift.interface'
import { mapSwap } from '../mapper/shift.mapper'
import { lockEmployees, rowsOf } from '../utils/shift.util'

const COLUMNS = `"id", "facility_id", "shift_a_id", "shift_b_id", "employee_a_id", "employee_b_id", "status", "reason", "requested_by", "accepted_by",
  "accepted_at", "decided_by", "decided_at", "decision_note", "created_at"`

/**
 * Intercambio de turnos: A propone (turno propio por turno de B) → B acepta → una TERCERA persona con permiso de aprobación decide.
 * Separación de funciones: el servicio rechaza al aprobador que sea A, B, quien propuso o quien aceptó, y la BD lo respalda
 * (trigger `shift_swap_guard` + CHECK). Al aprobar, el trigger `shift_swap_execute` mueve ambos turnos en la misma sentencia:
 * ambos cambian o ninguno, respetando cruces, descanso, tope semanal y novedades.
 */
@Injectable()
export class ShiftSwapService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async propose(dto: ProposeShiftSwapRequestDto, actor: ShiftActor): Promise<ShiftSwapView> {
    const facilityId = this.requireFacility(actor)
    if (dto.shiftId === dto.targetShiftId) throw new BadRequestException('A shift cannot be swapped with itself')
    return this.auditService.audited(
      async manager => {
        const me = await this.myEmployee(manager, actor)
        const shifts = rowsOf<{ id: string; employee_id: string; facility_id: string }>(
          await manager.query(
            `SELECT "id", "employee_id", "facility_id" FROM "shift_assignments" WHERE "id" = ANY($1::uuid[]) AND "tenant_id" = $2 ORDER BY "id" FOR UPDATE`,
            [[dto.shiftId, dto.targetShiftId], actor.tenantId]
          )
        )
        const own = shifts.find(s => s.id === dto.shiftId)
        const target = shifts.find(s => s.id === dto.targetShiftId)
        if (!own || !target || own.facility_id !== facilityId || target.facility_id !== facilityId)
          throw new NotFoundException('Shift not found in this facility')
        if (own.employee_id !== me) throw new ForbiddenException('You can only offer your own shifts')
        if (target.employee_id === me) throw new BadRequestException('The target shift must belong to another employee')
        await lockEmployees(manager, [own.employee_id, target.employee_id])
        const rows = rowsOf(
          await manager.query(
            `INSERT INTO "shift_swaps" ("tenant_id","facility_id","shift_a_id","shift_b_id","employee_a_id","employee_b_id","reason","requested_by")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${COLUMNS}`,
            [actor.tenantId, facilityId, own.id, target.id, own.employee_id, target.employee_id, dto.reason?.trim() ?? null, actor.userId]
          )
        )
        return mapSwap(rows[0])
      },
      swap => this.entry('CREATE', swap, actor, null, { shiftAId: swap.shiftAId, shiftBId: swap.shiftBId, status: swap.status })
    )
  }

  async accept(id: string, actor: ShiftActor): Promise<ShiftSwapView> {
    return this.counterpartDecision(id, actor, 'accepted')
  }

  async decline(id: string, actor: ShiftActor): Promise<ShiftSwapView> {
    return this.counterpartDecision(id, actor, 'declined')
  }

  async cancel(id: string, actor: ShiftActor): Promise<ShiftSwapView> {
    const facilityId = this.requireFacility(actor)
    return this.auditService.audited(
      async manager => {
        const rows = rowsOf(
          await manager.query(
            `UPDATE "shift_swaps" SET "status" = 'cancelled', "updated_at" = now()
             WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3 AND "requested_by" = $4 AND "status" IN ('proposed','accepted') RETURNING ${COLUMNS}`,
            [id, actor.tenantId, facilityId, actor.userId]
          )
        )
        if (!rows.length) await this.explainMiss(manager, id, actor, 'proposer')
        return mapSwap(rows[0])
      },
      swap => this.entry('STATE_CHANGE', swap, actor, { status: 'open' }, { status: swap.status })
    )
  }

  async approve(id: string, note: string | undefined, actor: ShiftActor): Promise<ShiftSwapView> {
    return this.decide(id, 'approved', note, actor)
  }

  async reject(id: string, note: string | undefined, actor: ShiftActor): Promise<ShiftSwapView> {
    if (!note?.trim()) throw new BadRequestException('A rejection requires a note')
    return this.decide(id, 'rejected', note, actor)
  }

  async list(actor: ShiftActor, status?: string): Promise<ShiftSwapView[]> {
    const rows = rowsOf(
      await this.dataSource.query(
        `SELECT ${COLUMNS} FROM "shift_swaps" WHERE "tenant_id" = $1 AND "facility_id" = $2 AND ($3::text IS NULL OR "status" = $3) ORDER BY "created_at" DESC LIMIT 500`,
        [actor.tenantId, this.requireFacility(actor), status ?? null]
      )
    )
    return rows.map(mapSwap)
  }

  /** Intercambios en los que participa el empleado vinculado al usuario autenticado. */
  async mine(actor: ShiftActor): Promise<ShiftSwapView[]> {
    const rows = rowsOf(
      await this.dataSource.query(
        `SELECT ${COLUMNS} FROM "shift_swaps" s
         WHERE s."tenant_id" = $1 AND (s."employee_a_id" IN (SELECT "id" FROM "employees" WHERE "tenant_id" = $1 AND "user_id" = $2)
            OR s."employee_b_id" IN (SELECT "id" FROM "employees" WHERE "tenant_id" = $1 AND "user_id" = $2)) ORDER BY s."created_at" DESC LIMIT 200`,
        [actor.tenantId, actor.userId]
      )
    )
    return rows.map(mapSwap)
  }

  // ── internos ─────────────────────────────────────────────────────────────

  /** B acepta o rechaza la propuesta (solo si es el empleado B y la propuesta sigue abierta). */
  private async counterpartDecision(id: string, actor: ShiftActor, to: 'accepted' | 'declined'): Promise<ShiftSwapView> {
    const facilityId = this.requireFacility(actor)
    return this.auditService.audited(
      async manager => {
        const me = await this.myEmployee(manager, actor)
        const rows = rowsOf(
          await manager.query(
            to === 'accepted'
              ? `UPDATE "shift_swaps" SET "status" = 'accepted', "accepted_by" = $4, "accepted_at" = now(), "updated_at" = now()
                 WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3 AND "employee_b_id" = $5 AND "status" = 'proposed' RETURNING ${COLUMNS}`
              : `UPDATE "shift_swaps" SET "status" = 'declined', "updated_at" = now()
                 WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3 AND $4::uuid IS NOT NULL AND "employee_b_id" = $5 AND "status" = 'proposed' RETURNING ${COLUMNS}`,
            [id, actor.tenantId, facilityId, actor.userId, me]
          )
        )
        if (!rows.length) await this.explainMiss(manager, id, actor, 'counterpart')
        return mapSwap(rows[0])
      },
      swap => this.entry('STATE_CHANGE', swap, actor, { status: 'proposed' }, { status: swap.status })
    )
  }

  /** Aprobación/rechazo por una tercera persona. Al aprobar, la BD mueve ambos turnos de forma atómica. */
  private async decide(id: string, to: 'approved' | 'rejected', note: string | undefined, actor: ShiftActor): Promise<ShiftSwapView> {
    const facilityId = this.requireFacility(actor)
    return this.auditService
      .audited(
        async manager => {
          const found = rowsOf<{ employee_a_id: string; employee_b_id: string; requested_by: string; accepted_by: string | null }>(
            await manager.query(
              'SELECT "employee_a_id","employee_b_id","requested_by","accepted_by" FROM "shift_swaps" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3',
              [id, actor.tenantId, facilityId]
            )
          )[0]
          if (!found) throw new NotFoundException('Swap not found')
          const users = rowsOf<{ user_id: string | null }>(
            await manager.query('SELECT "user_id" FROM "employees" WHERE "id" = ANY($1::uuid[]) AND "tenant_id" = $2', [
              [found.employee_a_id, found.employee_b_id],
              actor.tenantId
            ])
          ).map(r => r.user_id)
          if ([...users, found.requested_by, found.accepted_by].includes(actor.userId)) {
            throw new ForbiddenException('The approver must be a third person, different from both employees and from who proposed or accepted')
          }
          await lockEmployees(manager, [found.employee_a_id, found.employee_b_id])
          const rows = rowsOf(
            await manager.query(
              `UPDATE "shift_swaps" SET "status" = $4, "decided_by" = $5, "decided_at" = now(), "decision_note" = $6, "updated_at" = now()
             WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3 AND "status" = 'accepted' RETURNING ${COLUMNS}`,
              [id, actor.tenantId, facilityId, to, actor.userId, note?.trim() ?? null]
            )
          )
          if (!rows.length) await this.explainMiss(manager, id, actor, 'none')
          const swap = mapSwap(rows[0])
          const moved =
            to === 'approved'
              ? rowsOf<{ id: string; employee_id: string }>(
                  await manager.query('SELECT "id","employee_id" FROM "shift_assignments" WHERE "id" = ANY($1::uuid[])', [
                    [swap.shiftAId, swap.shiftBId]
                  ])
                )
              : []
          return { swap, moved }
        },
        ({ swap, moved }) => [
          ...this.entry(
            'STATE_CHANGE',
            swap,
            actor,
            { status: 'accepted' },
            { status: swap.status, decidedBy: swap.decidedBy, decisionNote: swap.decisionNote }
          ),
          ...moved.map(shift => ({
            action: 'UPDATE' as const,
            resourceType: 'shift_assignment',
            resourceId: shift.id,
            actorUserId: actor.userId,
            tenantId: actor.tenantId,
            facilityId,
            beforeSummary: { employeeId: shift.id === swap.shiftAId ? swap.employeeAId : swap.employeeBId },
            afterSummary: { employeeId: shift.employee_id, swapId: swap.id }
          }))
        ]
      )
      .then(result => result.swap)
  }

  private entry(
    action: 'CREATE' | 'STATE_CHANGE',
    swap: ShiftSwapView,
    actor: ShiftActor,
    before: Record<string, unknown> | null,
    after: Record<string, unknown>
  ) {
    return [
      {
        action,
        resourceType: 'shift_swap',
        resourceId: swap.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: before,
        afterSummary: after
      }
    ]
  }

  /**
   * Distingue "no existe" (404), "no eres la persona indicada" (403) y "estado distinto" (409) cuando una escritura
   * condicionada no afectó filas. `role` indica quién debía ser el actor (proponente o contraparte).
   */
  private async explainMiss(manager: EntityManager, id: string, actor: ShiftActor, role: 'proposer' | 'counterpart' | 'none'): Promise<never> {
    const rows = rowsOf<{ status: string; requested_by: string; employee_b_id: string }>(
      await manager.query(
        'SELECT "status","requested_by","employee_b_id" FROM "shift_swaps" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3',
        [id, actor.tenantId, actor.facilityId]
      )
    )
    if (!rows.length) throw new NotFoundException('Swap not found')
    const allowed =
      role === 'none'
        ? true
        : role === 'proposer'
          ? rows[0].requested_by === actor.userId
          : rowsOf(await manager.query('SELECT 1 FROM "employees" WHERE "id" = $1 AND "user_id" = $2', [rows[0].employee_b_id, actor.userId]))
              .length > 0
    if (!allowed)
      throw new ForbiddenException(
        role === 'proposer' ? 'Only the proposer can cancel an open swap' : 'Only the employee who receives the shift can answer the proposal'
      )
    throw new ConflictException(`Swap is ${rows[0].status}; the requested change is not possible`)
  }

  private async myEmployee(manager: EntityManager, actor: ShiftActor): Promise<string> {
    const rows = rowsOf<{ id: string; status: string }>(
      await manager.query('SELECT "id","status" FROM "employees" WHERE "tenant_id" = $1 AND "user_id" = $2', [actor.tenantId, actor.userId])
    )
    if (!rows.length) throw new ForbiddenException('No employee record is linked to your user')
    return rows[0].id
  }

  private requireFacility(actor: ShiftActor): string {
    if (!actor.facilityId) throw new ForbiddenException('Facility context required')
    return actor.facilityId
  }
}
