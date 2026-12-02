import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { rowsOf } from 'src/payroll/utils/row.util'
import { CreateParameterChangeRequestDto, ParameterChangeRequestQueryDto } from '../dto/request/parameter-request.dto'
import { ParameterActor } from '../interfaces/parameter.interface'
import { mapRequest } from '../mapper/parameter-response.mapper'
import { ParameterService } from './parameter.service'
import { assertFacilityAccess, conflict, isCode, LOCK_SQL, Row } from './parameter-support'

const REQUEST_SELECT = `SELECT r.*, d."code" AS "definition_code", d."name" AS "definition_name"
  FROM "parameter_change_requests" r JOIN "parameter_definitions" d ON d."id" = r."definition_id"`

/**
 * Cambio de parámetros sensibles con dos personas: quien propone (parameter:write) no puede resolver (parameter:approve).
 * La aprobación resuelve la solicitud con un UPDATE condicional y escribe la nueva versión del valor en la MISMA transacción;
 * la BD exige además approved_by distinto de changed_by en la versión.
 */
@Injectable()
export class ParameterRequestService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly parameters: ParameterService
  ) {}

  async create(definitionId: string, dto: CreateParameterChangeRequestDto, actor: ParameterActor): Promise<Record<string, unknown>> {
    assertFacilityAccess(actor, dto.facilityId)
    const reason = dto.reason.trim()
    if (!reason) throw new BadRequestException('El motivo es obligatorio')
    try {
      const id = await this.auditService.audited(
        async manager => {
          const def = await this.parameters.definitionRow(manager, definitionId, actor)
          if (!def.is_sensitive) throw new ConflictException('El parámetro no es sensible: asigne el valor directamente')
          if (def.scope === 'hospital' && dto.facilityId)
            throw new BadRequestException('El parámetro es de alcance hospital y no admite valor por sede')
          const rows: Row[] = await manager.query(
            `INSERT INTO "parameter_change_requests" ("tenant_id","definition_id","facility_id","proposed_value","effective_from","reason","requested_by")
             VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7) RETURNING "id"`,
            [actor.tenantId, definitionId, dto.facilityId ?? null, JSON.stringify(dto.value), dto.effectiveFrom ?? null, reason, actor.userId]
          )
          return { id: String(rows[0].id), code: String(def.code) }
        },
        ({ id, code }) => ({
          action: 'CREATE',
          resourceType: 'parameter_change_request',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          afterSummary: { code, facilityId: dto.facilityId ?? null, reason }
        })
      )
      return this.get(id.id, actor)
    } catch (error) {
      if (isCode(error, '23505')) throw conflict('Ya existe una solicitud pendiente para ese parámetro y sede')
      throw error
    }
  }

  async get(id: string, actor: ParameterActor): Promise<Record<string, unknown>> {
    const rows: Row[] = await this.dataSource.query(`${REQUEST_SELECT} WHERE r."id" = $1 AND r."tenant_id" = $2`, [id, actor.tenantId])
    if (!rows.length) throw new NotFoundException('Solicitud de cambio no encontrada')
    return mapRequest(rows[0])
  }

  async list(query: ParameterChangeRequestQueryDto, actor: ParameterActor) {
    const params: unknown[] = [actor.tenantId]
    const where = ['r."tenant_id" = $1']
    if (query.status) {
      params.push(query.status)
      where.push(`r."status" = $${params.length}`)
    }
    if (query.definitionId) {
      params.push(query.definitionId)
      where.push(`r."definition_id" = $${params.length}`)
    }
    const page = query.page ?? 1
    const limit = query.limit ?? 50
    const total: Row[] = await this.dataSource.query(
      `SELECT count(*)::int AS n FROM "parameter_change_requests" r WHERE ${where.join(' AND ')}`,
      params
    )
    const rows: Row[] = await this.dataSource.query(
      `${REQUEST_SELECT} WHERE ${where.join(' AND ')} ORDER BY r."requested_at" DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
      params
    )
    return { items: rows.map(mapRequest), total: Number(total[0].n), page, limit }
  }

  /** Aprueba: otra persona distinta de quien propuso; escribe la versión del valor en la misma transacción. */
  async approve(id: string, note: string | undefined, actor: ParameterActor): Promise<Record<string, unknown>> {
    await this.auditService
      .audited(
        async manager => {
          const req = await this.lockPending(manager, id, actor, 'aprobar')
          await manager.query(LOCK_SQL, [req.definition_id, req.facility_id])
          const updated = rowsOf<Row>(
            await manager.query(
              `UPDATE "parameter_change_requests" SET "status" = 'approved', "decided_by" = $1, "decided_at" = clock_timestamp(), "decision_note" = $2
             WHERE "id" = $3 AND "tenant_id" = $4 AND "status" = 'pending' AND "requested_by" <> $1 RETURNING "id"`,
              [actor.userId, note?.trim() || null, id, actor.tenantId]
            )
          )
          if (updated.length !== 1) throw conflict('La solicitud ya fue resuelta por otra persona')
          const def = await this.parameters.definitionRow(manager, String(req.definition_id), actor)
          await manager.query(
            `INSERT INTO "parameter_values" ("tenant_id","definition_id","facility_id","version","value","effective_from","reason","changed_by","approved_by","change_request_id")
           VALUES ($1,$2,$3,0,$4::jsonb,COALESCE($5::timestamptz, clock_timestamp()),$6,$7,$8,$9)`,
            [
              actor.tenantId,
              req.definition_id,
              req.facility_id,
              JSON.stringify(req.proposed_value),
              req.effective_from,
              req.reason,
              req.requested_by,
              actor.userId,
              id
            ]
          )
          return { code: String(def.code), facilityId: req.facility_id as string | null }
        },
        applied => ({
          action: 'STATE_CHANGE',
          resourceType: 'parameter_change_request',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          afterSummary: { status: 'approved', code: applied.code, facilityId: applied.facilityId, note: note?.trim() || null }
        })
      )
      .catch((error: unknown) => {
        if (isCode(error, '23505')) throw conflict('Otro cambio del mismo parámetro se registró al mismo tiempo; recargue e intente de nuevo')
        throw error
      })
    this.parameters.invalidateCache(actor.tenantId)
    return this.get(id, actor)
  }

  async reject(id: string, note: string, actor: ParameterActor): Promise<Record<string, unknown>> {
    if (!note.trim()) throw new BadRequestException('El motivo del rechazo es obligatorio')
    await this.resolve(id, actor, 'rejected', note.trim(), 'rechazar')
    return this.get(id, actor)
  }

  /** Solo quien propuso puede cancelar su solicitud pendiente. */
  async cancel(id: string, actor: ParameterActor): Promise<Record<string, unknown>> {
    await this.auditService.audited(
      async manager => {
        const rows: Row[] = await manager.query('SELECT * FROM "parameter_change_requests" WHERE "id" = $1 AND "tenant_id" = $2 FOR UPDATE', [
          id,
          actor.tenantId
        ])
        if (!rows.length) throw new NotFoundException('Solicitud de cambio no encontrada')
        if (rows[0].requested_by !== actor.userId) throw new ForbiddenException('Solo quien propuso el cambio puede cancelarlo')
        const updated = rowsOf<Row>(
          await manager.query(
            `UPDATE "parameter_change_requests" SET "status" = 'cancelled', "decided_by" = $1, "decided_at" = clock_timestamp()
             WHERE "id" = $2 AND "tenant_id" = $3 AND "status" = 'pending' RETURNING "id"`,
            [actor.userId, id, actor.tenantId]
          )
        )
        if (updated.length !== 1) throw conflict('La solicitud ya fue resuelta')
      },
      () => ({
        action: 'STATE_CHANGE',
        resourceType: 'parameter_change_request',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { status: 'cancelled' }
      })
    )
    return this.get(id, actor)
  }

  private async resolve(id: string, actor: ParameterActor, status: 'rejected', note: string, verb: string): Promise<void> {
    await this.auditService.audited(
      async manager => {
        await this.lockPending(manager, id, actor, verb)
        const updated = rowsOf<Row>(
          await manager.query(
            `UPDATE "parameter_change_requests" SET "status" = $1, "decided_by" = $2, "decided_at" = clock_timestamp(), "decision_note" = $3
             WHERE "id" = $4 AND "tenant_id" = $5 AND "status" = 'pending' AND "requested_by" <> $2 RETURNING "id"`,
            [status, actor.userId, note, id, actor.tenantId]
          )
        )
        if (updated.length !== 1) throw conflict('La solicitud ya fue resuelta por otra persona')
      },
      () => ({
        action: 'STATE_CHANGE',
        resourceType: 'parameter_change_request',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { status, note }
      })
    )
  }

  /** Bloquea la solicitud y verifica pendiente, sede y que quien resuelve no sea quien propuso (403). */
  private async lockPending(manager: import('typeorm').EntityManager, id: string, actor: ParameterActor, verb: string): Promise<Row> {
    const rows: Row[] = await manager.query('SELECT * FROM "parameter_change_requests" WHERE "id" = $1 AND "tenant_id" = $2 FOR UPDATE', [
      id,
      actor.tenantId
    ])
    if (!rows.length) throw new NotFoundException('Solicitud de cambio no encontrada')
    const req = rows[0]
    if (req.status !== 'pending') throw conflict(`La solicitud ya fue resuelta (${String(req.status)})`)
    if (req.requested_by === actor.userId) throw new ForbiddenException(`No puede ${verb} una solicitud que usted mismo propuso`)
    assertFacilityAccess(actor, req.facility_id as string | null)
    return req
  }
}
