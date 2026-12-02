import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common'
import { DataSource, EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { CreateTaxRateDto, UpdateSettingsDto } from '../dto/request/purchasing-request.dto'
import { PurchasingActor } from '../interfaces/purchasing.interface'
import { camelize, Row, returned } from '../utils/purchasing.util'

/** Parámetros del hospital: tope de segunda aprobación e impuestos. Sin valores sembrados: el hospital los define. */
@Injectable()
export class PurchaseSettingsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async get(actor: PurchasingActor): Promise<Record<string, unknown>> {
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "purchase_settings" WHERE "tenant_id" = $1', [actor.tenantId])
    if (!rows.length) return { configured: false, secondApprovalThreshold: null }
    return { configured: true, ...camelize(rows[0], ['secondApprovalThreshold']) }
  }

  /** Tope vigente; 422 si el hospital aún no lo configuró. */
  async requireThreshold(manager: EntityManager, tenantId: string): Promise<string> {
    const rows: Row[] = await manager.query('SELECT "second_approval_threshold" FROM "purchase_settings" WHERE "tenant_id" = $1', [tenantId])
    if (!rows.length) {
      throw new UnprocessableEntityException('El hospital no ha configurado el tope de aprobación de compras (PUT /purchasing/settings)')
    }
    return String(rows[0].second_approval_threshold)
  }

  async upsert(dto: UpdateSettingsDto, actor: PurchasingActor): Promise<Record<string, unknown>> {
    await this.auditService.audited(
      async manager => {
        const before: Row[] = await manager.query('SELECT "second_approval_threshold" FROM "purchase_settings" WHERE "tenant_id" = $1', [
          actor.tenantId
        ])
        await manager.query(
          `INSERT INTO "purchase_settings" ("tenant_id", "second_approval_threshold", "updated_by") VALUES ($1, $2, $3)
           ON CONFLICT ("tenant_id") DO UPDATE SET "second_approval_threshold" = EXCLUDED."second_approval_threshold", "updated_by" = EXCLUDED."updated_by", "updated_at" = now()`,
          [actor.tenantId, dto.secondApprovalThreshold, actor.userId]
        )
        return before[0] ? String(before[0].second_approval_threshold) : null
      },
      before => ({
        action: before === null ? 'CREATE' : 'UPDATE',
        resourceType: 'purchase_settings',
        resourceId: actor.tenantId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: before === null ? null : { secondApprovalThreshold: before },
        afterSummary: { secondApprovalThreshold: dto.secondApprovalThreshold }
      })
    )
    return this.get(actor)
  }

  async listTaxRates(actor: PurchasingActor): Promise<Array<Record<string, unknown>>> {
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "purchase_tax_rates" WHERE "tenant_id" = $1 ORDER BY "code"', [actor.tenantId])
    return rows.map(row => camelize(row, ['rate']))
  }

  async createTaxRate(dto: CreateTaxRateDto, actor: PurchasingActor): Promise<Record<string, unknown>> {
    const code = dto.code.trim().toUpperCase()
    const row = await this.auditService.audited(
      async manager => {
        const exists: Row[] = await manager.query('SELECT 1 FROM "purchase_tax_rates" WHERE "tenant_id" = $1 AND "code" = $2', [actor.tenantId, code])
        if (exists.length) throw new ConflictException('Ya existe un impuesto con ese código')
        const rows: Row[] = await manager.query(
          'INSERT INTO "purchase_tax_rates" ("tenant_id", "code", "name", "rate", "created_by") VALUES ($1, $2, $3, $4, $5) RETURNING *',
          [actor.tenantId, code, dto.name.trim(), dto.rate, actor.userId]
        )
        return rows[0]
      },
      created => ({
        action: 'CREATE',
        resourceType: 'purchase_tax_rate',
        resourceId: String(created.id),
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { code, rate: dto.rate }
      })
    )
    return camelize(row, ['rate'])
  }

  async setTaxRateActive(id: string, active: boolean, actor: PurchasingActor): Promise<Record<string, unknown>> {
    const row = await this.auditService.audited(
      async manager => {
        const rows: Row[] = returned(
          await manager.query('UPDATE "purchase_tax_rates" SET "active" = $3 WHERE "id" = $1 AND "tenant_id" = $2 RETURNING *', [
            id,
            actor.tenantId,
            active
          ])
        )
        if (!rows.length) throw new NotFoundException('Impuesto no encontrado')
        return rows[0]
      },
      updated => ({
        action: 'UPDATE',
        resourceType: 'purchase_tax_rate',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { code: updated.code, active }
      })
    )
    return camelize(row, ['rate'])
  }
}
