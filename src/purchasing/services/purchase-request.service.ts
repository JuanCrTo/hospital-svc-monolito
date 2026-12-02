import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { PURCHASE_SEQUENCES } from '../constants/purchasing.constants'
import { CreatePurchaseRequestDto, ListQueryDto } from '../dto/request/purchasing-request.dto'
import { PurchasingActor } from '../interfaces/purchasing.interface'
import { camelize, nextNumber, Row, returned } from '../utils/purchasing.util'

/** Solicitudes de compra por sede: líneas con medicamento del catálogo o ítem libre. */
@Injectable()
export class PurchaseRequestService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async create(dto: CreatePurchaseRequestDto, actor: PurchasingActor): Promise<Record<string, unknown>> {
    dto.lines.forEach((line, index) => {
      if (!!line.medicationId === !!line.description?.trim()) {
        throw new BadRequestException(`Línea ${index + 1}: indique el medicamento del catálogo o la descripción del ítem libre (uno solo)`)
      }
    })
    const created = await this.auditService.audited(
      async manager => {
        for (const id of new Set(dto.lines.map(l => l.medicationId).filter(Boolean))) {
          const meds: Row[] = await manager.query('SELECT "status" FROM "medications" WHERE "id" = $1 AND "tenant_id" = $2', [id, actor.tenantId])
          if (!meds.length) throw new NotFoundException('Medicamento no encontrado')
          if (meds[0].status !== 'active') throw new ConflictException('El medicamento está inactivo')
        }
        const number = await nextNumber(manager, actor.tenantId, PURCHASE_SEQUENCES.request)
        const rows: Row[] = await manager.query(
          `INSERT INTO "purchase_requests" ("tenant_id", "facility_id", "number", "justification", "requested_by") VALUES ($1, $2, $3, $4, $5) RETURNING "id"`,
          [actor.tenantId, actor.facilityId, number, dto.justification.trim(), actor.userId]
        )
        const id = String(rows[0].id)
        let lineNo = 0
        for (const line of dto.lines) {
          await manager.query(
            `INSERT INTO "purchase_request_lines" ("tenant_id", "request_id", "line_no", "medication_id", "description", "unit", "quantity", "notes")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
              actor.tenantId,
              id,
              ++lineNo,
              line.medicationId ?? null,
              line.description?.trim() || null,
              line.unit?.trim() || null,
              line.quantity,
              line.notes?.trim() || null
            ]
          )
        }
        return { id, number }
      },
      ({ id, number }) => ({
        action: 'CREATE',
        resourceType: 'purchase_request',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { number, lines: dto.lines.length }
      })
    )
    return this.findOne(created.id, actor)
  }

  async list(query: ListQueryDto, actor: PurchasingActor): Promise<Array<Record<string, unknown>>> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT r.*, (SELECT count(*) FROM "purchase_request_lines" l WHERE l."request_id" = r."id")::int AS "line_count"
         FROM "purchase_requests" r WHERE r."tenant_id" = $1 AND r."facility_id" = $2 AND ($3::text IS NULL OR r."status" = $3)
         ORDER BY r."created_at" DESC LIMIT 200`,
      [actor.tenantId, actor.facilityId, query.status ?? null]
    )
    return rows.map(row => camelize(row))
  }

  async findOne(id: string, actor: PurchasingActor): Promise<Record<string, unknown>> {
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "purchase_requests" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3', [
      id,
      actor.tenantId,
      actor.facilityId
    ])
    if (!rows.length) throw new NotFoundException('Solicitud de compra no encontrada')
    const lines: Row[] = await this.dataSource.query(
      `SELECT l.*, m."name" AS "medication_name", m."code" AS "medication_code" FROM "purchase_request_lines" l
         LEFT JOIN "medications" m ON m."id" = l."medication_id" WHERE l."request_id" = $1 ORDER BY l."line_no"`,
      [id]
    )
    return { ...camelize(rows[0]), lines: lines.map(l => camelize(l)) }
  }

  async cancel(id: string, reason: string, actor: PurchasingActor): Promise<Record<string, unknown>> {
    await this.auditService.audited(
      async manager => {
        const rows: Row[] = returned(
          await manager.query(
            `UPDATE "purchase_requests" SET "status" = 'cancelled', "status_reason" = $4, "updated_at" = now()
            WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3 AND "status" = 'pending' RETURNING "number"`,
            [id, actor.tenantId, actor.facilityId, reason.trim()]
          )
        )
        if (rows.length) return rows[0]
        const exists: Row[] = await manager.query(
          'SELECT "status" FROM "purchase_requests" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3',
          [id, actor.tenantId, actor.facilityId]
        )
        if (!exists.length) throw new NotFoundException('Solicitud de compra no encontrada')
        throw new ConflictException(`Solo se anula una solicitud pendiente (estado actual: ${String(exists[0].status)})`)
      },
      row => ({
        action: 'STATE_CHANGE',
        resourceType: 'purchase_request',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { status: 'pending' },
        afterSummary: { status: 'cancelled', number: row.number, reason }
      })
    )
    return this.findOne(id, actor)
  }
}
