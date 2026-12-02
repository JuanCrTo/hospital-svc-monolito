import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { DEFAULT_EXPIRY_ALERT_DAYS } from '../constants/supplier.constants'
import { CreateSupplierDocumentRequestDto } from '../dto/request/supplier-request.dto'
import { SupplierActor } from '../interfaces/supplier.interface'
import { mapDocument } from '../mapper/supplier-response.mapper'

type Row = Record<string, unknown>

/** Documentos y certificaciones con vencimiento. No se borran ni se editan: se anulan con motivo y se registra uno nuevo. */
@Injectable()
export class SupplierDocumentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  private async assertSupplier(id: string, actor: SupplierActor): Promise<void> {
    const rows: Row[] = await this.dataSource.query('SELECT 1 FROM "suppliers" WHERE "id" = $1 AND "tenant_id" = $2', [id, actor.tenantId])
    if (!rows.length) throw new NotFoundException('Proveedor no encontrado')
  }

  async list(supplierId: string, actor: SupplierActor): Promise<Array<Record<string, unknown>>> {
    await this.assertSupplier(supplierId, actor)
    const rows: Row[] = await this.dataSource.query(
      `SELECT d.*, (d."expires_on" - CURRENT_DATE)::int AS "days_to_expiry",
              CASE WHEN d."voided_at" IS NOT NULL THEN 'voided' WHEN d."expires_on" IS NULL THEN 'valid'
                   WHEN d."expires_on" < CURRENT_DATE THEN 'expired' WHEN d."expires_on" <= CURRENT_DATE + ${DEFAULT_EXPIRY_ALERT_DAYS} THEN 'expiring' ELSE 'valid' END AS "validity"
       FROM "supplier_documents" d WHERE d."supplier_id" = $1 AND d."tenant_id" = $2 ORDER BY d."created_at", d."id"`,
      [supplierId, actor.tenantId]
    )
    return rows.map(mapDocument)
  }

  async create(supplierId: string, dto: CreateSupplierDocumentRequestDto, actor: SupplierActor): Promise<Record<string, unknown>> {
    if (dto.issuedOn && dto.expiresOn && dto.expiresOn < dto.issuedOn)
      throw new BadRequestException('El vencimiento no puede ser anterior a la expedición')
    const id = await this.auditService.audited(
      async manager => {
        const sup: Row[] = await manager.query('SELECT 1 FROM "suppliers" WHERE "id" = $1 AND "tenant_id" = $2 FOR SHARE', [
          supplierId,
          actor.tenantId
        ])
        if (!sup.length) throw new NotFoundException('Proveedor no encontrado')
        const rows: Row[] = await manager.query(
          `INSERT INTO "supplier_documents" ("tenant_id","supplier_id","doc_type","number","issued_on","expires_on","notes","created_by")
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING "id"`,
          [
            actor.tenantId,
            supplierId,
            dto.docType,
            dto.number?.trim() || null,
            dto.issuedOn ?? null,
            dto.expiresOn ?? null,
            dto.notes?.trim() || null,
            actor.userId
          ]
        )
        return String(rows[0].id)
      },
      docId => ({
        action: 'CREATE',
        resourceType: 'supplier_document',
        resourceId: docId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { supplierId, docType: dto.docType, expiresOn: dto.expiresOn ?? null }
      })
    )
    return (await this.list(supplierId, actor)).find(d => d.id === id) as Record<string, unknown>
  }

  async void(supplierId: string, docId: string, reason: string, actor: SupplierActor): Promise<Record<string, unknown>> {
    const text = reason.trim()
    if (!text) throw new BadRequestException('El motivo es obligatorio')
    await this.auditService.audited(
      async manager => {
        const result: [unknown[], number] = await manager.query(
          `UPDATE "supplier_documents" SET "voided_at" = now(), "voided_by" = $1, "void_reason" = $2
           WHERE "id" = $3 AND "supplier_id" = $4 AND "tenant_id" = $5 AND "voided_at" IS NULL`,
          [actor.userId, text, docId, supplierId, actor.tenantId]
        )
        if (result[1] !== 1) {
          const exists: Row[] = await manager.query(
            'SELECT 1 FROM "supplier_documents" WHERE "id" = $1 AND "supplier_id" = $2 AND "tenant_id" = $3',
            [docId, supplierId, actor.tenantId]
          )
          if (!exists.length) throw new NotFoundException('Documento no encontrado')
          throw new ConflictException('El documento ya está anulado')
        }
      },
      () => ({
        action: 'STATE_CHANGE',
        resourceType: 'supplier_document',
        resourceId: docId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { supplierId, voided: true, reason: text }
      })
    )
    return (await this.list(supplierId, actor)).find(d => d.id === docId) as Record<string, unknown>
  }

  /** Alertas: documentos vigentes ya vencidos o que vencen dentro de la ventana, de proveedores no inactivos. */
  async expiring(days: number | undefined, actor: SupplierActor): Promise<Array<Record<string, unknown>>> {
    const window = days ?? DEFAULT_EXPIRY_ALERT_DAYS
    const rows: Row[] = await this.dataSource.query(
      `SELECT d.*, (d."expires_on" - CURRENT_DATE)::int AS "days_to_expiry", (d."expires_on" < CURRENT_DATE) AS "expired",
              s."code" AS "supplier_code", s."name" AS "supplier_name", s."status" AS "supplier_status"
       FROM "supplier_documents" d JOIN "suppliers" s ON s."id" = d."supplier_id" AND s."tenant_id" = d."tenant_id"
       WHERE d."tenant_id" = $1 AND d."voided_at" IS NULL AND d."expires_on" IS NOT NULL AND d."expires_on" <= CURRENT_DATE + $2::int AND s."status" <> 'inactive'
       ORDER BY d."expires_on", s."code"`,
      [actor.tenantId, window]
    )
    return rows.map(mapDocument)
  }
}
