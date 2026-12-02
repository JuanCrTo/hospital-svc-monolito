import { Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { CreateSupplierEvaluationRequestDto } from '../dto/request/supplier-request.dto'
import { SupplierActor } from '../interfaces/supplier.interface'
import { mapEvaluation } from '../mapper/supplier-response.mapper'

type Row = Record<string, unknown>

/** Evaluaciones por criterios (1-5). Históricas e inmutables; el promedio por criterio y general sale de la BD. */
@Injectable()
export class SupplierEvaluationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async create(supplierId: string, dto: CreateSupplierEvaluationRequestDto, actor: SupplierActor): Promise<Record<string, unknown>> {
    const id = await this.auditService.audited(
      async manager => {
        const sup: Row[] = await manager.query('SELECT 1 FROM "suppliers" WHERE "id" = $1 AND "tenant_id" = $2 FOR SHARE', [
          supplierId,
          actor.tenantId
        ])
        if (!sup.length) throw new NotFoundException('Proveedor no encontrado')
        const rows: Row[] = await manager.query(
          `INSERT INTO "supplier_evaluations" ("tenant_id","supplier_id","evaluated_by","quality","delivery","price","service","compliance","comments")
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING "id"`,
          [actor.tenantId, supplierId, actor.userId, dto.quality, dto.delivery, dto.price, dto.service, dto.compliance, dto.comments?.trim() || null]
        )
        return String(rows[0].id)
      },
      evalId => ({
        action: 'CREATE',
        resourceType: 'supplier_evaluation',
        resourceId: evalId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { supplierId, quality: dto.quality, delivery: dto.delivery, price: dto.price, service: dto.service, compliance: dto.compliance }
      })
    )
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "supplier_evaluations" WHERE "id" = $1 AND "tenant_id" = $2', [id, actor.tenantId])
    return mapEvaluation(rows[0])
  }

  async list(
    supplierId: string,
    actor: SupplierActor
  ): Promise<{ average: Record<string, number | null>; count: number; items: Array<Record<string, unknown>> }> {
    const sup: Row[] = await this.dataSource.query('SELECT 1 FROM "suppliers" WHERE "id" = $1 AND "tenant_id" = $2', [supplierId, actor.tenantId])
    if (!sup.length) throw new NotFoundException('Proveedor no encontrado')
    const rows: Row[] = await this.dataSource.query(
      'SELECT * FROM "supplier_evaluations" WHERE "supplier_id" = $1 AND "tenant_id" = $2 ORDER BY "evaluated_at" DESC, "id"',
      [supplierId, actor.tenantId]
    )
    const avg: Row[] = await this.dataSource.query(
      `SELECT round(avg("quality"),2) AS quality, round(avg("delivery"),2) AS delivery, round(avg("price"),2) AS price,
              round(avg("service"),2) AS service, round(avg("compliance"),2) AS compliance, round(avg("overall"),2) AS overall
       FROM "supplier_evaluations" WHERE "supplier_id" = $1 AND "tenant_id" = $2`,
      [supplierId, actor.tenantId]
    )
    const a = avg[0]
    const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))
    return {
      average: {
        quality: n(a.quality),
        delivery: n(a.delivery),
        price: n(a.price),
        service: n(a.service),
        compliance: n(a.compliance),
        overall: n(a.overall)
      },
      count: rows.length,
      items: rows.map(mapEvaluation)
    }
  }
}
