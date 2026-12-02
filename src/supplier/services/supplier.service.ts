import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource, EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { camelize } from 'src/payroll/utils/row.util'
import { computeNitVerificationDigit, isValidNitVerificationDigit, parseNit } from 'src/payer/utils/nit.util'
import {
  DEFAULT_EXPIRY_ALERT_DAYS,
  MAX_SUPPLIER_EXPORT_ROWS,
  SUPPLIER_CODE_PADDING,
  SUPPLIER_CODE_PREFIX,
  SUPPLIER_SEQUENCE_PERIOD,
  SUPPLIER_SEQUENCE_SCOPE
} from '../constants/supplier.constants'
import {
  ChangeSupplierStatusRequestDto,
  CreateSupplierContactRequestDto,
  CreateSupplierRequestDto,
  SupplierBankingRequestDto,
  SupplierExportQueryRequestDto,
  SupplierQueryRequestDto,
  UpdateSupplierContactRequestDto,
  UpdateSupplierRequestDto
} from '../dto/request/supplier-request.dto'
import { SupplierActor } from '../interfaces/supplier.interface'
import { csvCell, mapSupplier } from '../mapper/supplier-response.mapper'

type Row = Record<string, unknown>

const NEXT_NUMBER_SQL = `
  INSERT INTO "tenant_sequences" ("tenant_id", "scope", "period", "last_value") VALUES ($1, $2, $3, 1)
  ON CONFLICT ("tenant_id", "scope", "period") DO UPDATE SET "last_value" = "tenant_sequences"."last_value" + 1, "updated_at" = now()
  RETURNING "last_value"
`

/** Subconsultas de alertas de vencimiento (documentos vigentes, no anulados). */
const ALERT_COLUMNS = `
  (SELECT count(*) FROM "supplier_documents" d WHERE d."supplier_id" = s."id" AND d."voided_at" IS NULL AND d."expires_on" < CURRENT_DATE)::int AS "expired_documents",
  (SELECT count(*) FROM "supplier_documents" d WHERE d."supplier_id" = s."id" AND d."voided_at" IS NULL AND d."expires_on" >= CURRENT_DATE AND d."expires_on" <= CURRENT_DATE + ${DEFAULT_EXPIRY_ALERT_DAYS})::int AS "expiring_documents",
  (SELECT round(avg(e."overall"), 2) FROM "supplier_evaluations" e WHERE e."supplier_id" = s."id") AS "rating_average",
  (SELECT count(*) FROM "supplier_evaluations" e WHERE e."supplier_id" = s."id")::int AS "evaluation_count"
`

const isCode = (error: unknown, code: string): boolean => {
  const driver = (error as { driverError?: unknown })?.driverError ?? error
  return typeof driver === 'object' && driver !== null && 'code' in driver && (driver as { code?: string }).code === code
}

const clean = (value: string | undefined | null): string | null => (value === undefined || value === null ? null : value.trim() || null)

/**
 * Proveedores. La BD hace cumplir lo crítico (NIT con DV y único, transiciones de estado con motivo, identidad inmutable,
 * historial inmutable); aquí se validan los datos, se serializa el cambio de estado (FOR UPDATE + UPDATE condicional) y se
 * audita en la misma transacción. Los datos bancarios solo salen por `getBanking` (permiso propio, lectura auditada).
 */
@Injectable()
export class SupplierService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  // ── Catálogo ─────────────────────────────────────────────────────────────

  async create(dto: CreateSupplierRequestDto, actor: SupplierActor): Promise<Record<string, unknown>> {
    const { nit, dv } = this.resolveNit(dto.taxId, dto.verificationDigit)
    const name = dto.name.trim()
    if (!name) throw new BadRequestException('La razón social es obligatoria')
    try {
      const id = await this.auditService.audited(
        async manager => {
          const seq: Array<{ last_value: number | string }> = await manager.query(NEXT_NUMBER_SQL, [
            actor.tenantId,
            SUPPLIER_SEQUENCE_SCOPE,
            SUPPLIER_SEQUENCE_PERIOD
          ])
          const code = `${SUPPLIER_CODE_PREFIX}-${String(Number(seq[0].last_value)).padStart(SUPPLIER_CODE_PADDING, '0')}`
          const rows: Row[] = await manager.query(
            `INSERT INTO "suppliers" ("tenant_id","code","name","trade_name","tax_id","tax_id_dv","supplier_type","address","city","department_name","country",
                                      "phone","email","payment_terms_days","status_changed_by","created_by")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,COALESCE($11,'Colombia'),$12,$13,$14,$15,$15) RETURNING "id","code"`,
            [
              actor.tenantId,
              code,
              name,
              clean(dto.tradeName),
              nit,
              dv,
              dto.supplierType,
              clean(dto.address),
              clean(dto.city),
              clean(dto.departmentName),
              clean(dto.country),
              clean(dto.phone),
              clean(dto.email)?.toLowerCase() ?? null,
              dto.paymentTermsDays ?? 0,
              actor.userId
            ]
          )
          return { id: String(rows[0].id), code }
        },
        ({ id, code }) => ({
          action: 'CREATE',
          resourceType: 'supplier',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          afterSummary: { code, name, taxId: `${nit}-${dv}`, supplierType: dto.supplierType }
        })
      )
      return this.findById(id.id, actor)
    } catch (error) {
      if (isCode(error, '23505')) throw new ConflictException('Ya existe un proveedor con ese NIT en este hospital')
      throw error
    }
  }

  async update(id: string, dto: UpdateSupplierRequestDto, actor: SupplierActor): Promise<Record<string, unknown>> {
    const map: Array<[keyof UpdateSupplierRequestDto, string]> = [
      ['name', 'name'],
      ['tradeName', 'trade_name'],
      ['supplierType', 'supplier_type'],
      ['address', 'address'],
      ['city', 'city'],
      ['departmentName', 'department_name'],
      ['country', 'country'],
      ['phone', 'phone'],
      ['email', 'email'],
      ['paymentTermsDays', 'payment_terms_days']
    ]
    const sets: string[] = []
    const values: unknown[] = []
    for (const [key, column] of map) {
      if (dto[key] === undefined) continue
      let value: unknown = dto[key]
      if (typeof value === 'string') value = key === 'email' ? (clean(value)?.toLowerCase() ?? null) : clean(value)
      if ((key === 'name' || key === 'country') && value === null)
        throw new BadRequestException(`${key === 'name' ? 'La razón social' : 'El país'} no puede quedar vacío`)
      values.push(value)
      sets.push(`"${column}" = $${values.length}`)
    }
    if (!sets.length) throw new BadRequestException('No hay cambios que aplicar')
    await this.auditService.audited(
      async manager => {
        const before = await this.lock(manager, id, actor)
        values.push(id, actor.tenantId)
        await manager.query(
          `UPDATE "suppliers" SET ${sets.join(', ')} WHERE "id" = $${values.length - 1} AND "tenant_id" = $${values.length}`,
          values
        )
        return before
      },
      before => ({
        action: 'UPDATE',
        resourceType: 'supplier',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        beforeSummary: { name: before.name, supplierType: before.supplier_type, paymentTermsDays: before.payment_terms_days },
        afterSummary: { changed: map.filter(([key]) => dto[key] !== undefined).map(([key]) => key) }
      })
    )
    return this.findById(id, actor)
  }

  async findById(id: string, actor: SupplierActor): Promise<Record<string, unknown>> {
    const rows: Row[] = await this.dataSource.query(`SELECT s.*, ${ALERT_COLUMNS} FROM "suppliers" s WHERE s."id" = $1 AND s."tenant_id" = $2`, [
      id,
      actor.tenantId
    ])
    if (!rows.length) throw new NotFoundException('Proveedor no encontrado')
    return mapSupplier(rows[0])
  }

  async list(
    query: SupplierQueryRequestDto,
    actor: SupplierActor
  ): Promise<{ items: Array<Record<string, unknown>>; total: number; page: number; limit: number }> {
    const { where, params } = this.filters(query, actor)
    const page = query.page ?? 1
    const limit = query.limit ?? 50
    const total: Row[] = await this.dataSource.query(`SELECT count(*)::int AS n FROM "suppliers" s WHERE ${where}`, params)
    const rows: Row[] = await this.dataSource.query(
      `SELECT s.*, ${ALERT_COLUMNS} FROM "suppliers" s WHERE ${where} ORDER BY s."name", s."code" LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
      params
    )
    return { items: rows.map(mapSupplier), total: Number(total[0].n), page, limit }
  }

  private filters(query: SupplierExportQueryRequestDto, actor: SupplierActor): { where: string; params: unknown[] } {
    const params: unknown[] = [actor.tenantId]
    const where = ['s."tenant_id" = $1']
    if (query.q?.trim()) {
      params.push(`%${query.q.trim().replace(/[\\%_]/g, m => `\\${m}`)}%`)
      where.push(
        `(s."name" ILIKE $${params.length} OR s."trade_name" ILIKE $${params.length} OR s."tax_id" ILIKE $${params.length} OR s."code" ILIKE $${params.length})`
      )
    }
    if (query.supplierType) {
      params.push(query.supplierType)
      where.push(`s."supplier_type" = $${params.length}`)
    }
    if (query.status) {
      params.push(query.status)
      where.push(`s."status" = $${params.length}`)
    }
    if (query.documentAlerts) {
      where.push(
        `EXISTS (SELECT 1 FROM "supplier_documents" d WHERE d."supplier_id" = s."id" AND d."voided_at" IS NULL AND d."expires_on" <= CURRENT_DATE + ${DEFAULT_EXPIRY_ALERT_DAYS})`
      )
    }
    return { where: where.join(' AND '), params }
  }

  /** CSV auditado de la búsqueda (sin datos bancarios). */
  async exportCsv(query: SupplierExportQueryRequestDto, actor: SupplierActor): Promise<{ csv: string; rows: number }> {
    const { where, params } = this.filters(query, actor)
    const rows: Row[] = await this.dataSource.query(
      `SELECT s.*, ${ALERT_COLUMNS} FROM "suppliers" s WHERE ${where} ORDER BY s."code" LIMIT ${MAX_SUPPLIER_EXPORT_ROWS}`,
      params
    )
    const header = [
      'code',
      'name',
      'trade_name',
      'tax_id',
      'type',
      'status',
      'city',
      'phone',
      'email',
      'payment_terms_days',
      'expired_documents',
      'expiring_documents',
      'rating_average'
    ]
    const body = rows.map(r =>
      [
        r.code,
        r.name,
        r.trade_name,
        `${String(r.tax_id)}-${String(r.tax_id_dv)}`,
        r.supplier_type,
        r.status,
        r.city,
        r.phone,
        r.email,
        r.payment_terms_days,
        r.expired_documents,
        r.expiring_documents,
        r.rating_average
      ]
        .map(csvCell)
        .join(',')
    )
    await this.auditService.record({
      action: 'EXPORT',
      resourceType: 'supplier',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: {
        rows: rows.length,
        filters: {
          q: query.q ?? null,
          supplierType: query.supplierType ?? null,
          status: query.status ?? null,
          documentAlerts: query.documentAlerts ?? false
        }
      }
    })
    return { csv: [header.join(','), ...body].join('\n') + '\n', rows: rows.length }
  }

  // ── Estado ───────────────────────────────────────────────────────────────

  /** Fila bloqueada (FOR UPDATE), escritura condicionada al estado leído; la BD valida transición y motivo. */
  async changeStatus(id: string, dto: ChangeSupplierStatusRequestDto, actor: SupplierActor): Promise<Record<string, unknown>> {
    const reason = dto.reason.trim()
    if (!reason) throw new BadRequestException('El motivo es obligatorio')
    await this.auditService.audited(
      async manager => {
        const supplier = await this.lock(manager, id, actor)
        if (supplier.status === dto.status) throw new ConflictException(`El proveedor ya está ${String(supplier.status)}`)
        const result: [unknown[], number] = await manager.query(
          `UPDATE "suppliers" SET "status" = $1, "status_reason" = $2, "status_changed_by" = $3
           WHERE "id" = $4 AND "tenant_id" = $5 AND "status" = $6`,
          [dto.status, reason, actor.userId, id, actor.tenantId, supplier.status]
        )
        if (result[1] !== 1) throw new ConflictException('El proveedor fue modificado simultáneamente; recargue e intente de nuevo')
        return String(supplier.status)
      },
      from => ({
        action: 'STATE_CHANGE',
        resourceType: 'supplier',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        beforeSummary: { status: from },
        afterSummary: { status: dto.status, reason }
      })
    )
    return this.findById(id, actor)
  }

  async history(id: string, actor: SupplierActor): Promise<Array<Record<string, unknown>>> {
    await this.findById(id, actor)
    const rows: Row[] = await this.dataSource.query(
      'SELECT * FROM "supplier_status_history" WHERE "supplier_id" = $1 AND "tenant_id" = $2 ORDER BY "changed_at", "id"',
      [id, actor.tenantId]
    )
    return rows.map(row => camelize(row))
  }

  /** Punto de integración con Compras: dentro de SU transacción, bloquea el proveedor y exige que esté activo (409 si no). */
  async assertCanReceiveOrders(manager: EntityManager, supplierId: string): Promise<void> {
    await manager.query('SELECT supplier_assert_active($1)', [supplierId])
  }

  // ── Datos bancarios (permiso propio; la lectura se audita) ───────────────

  async getBanking(id: string, actor: SupplierActor): Promise<Record<string, unknown>> {
    const rows: Row[] = await this.dataSource.query(
      'SELECT "code","bank_name","bank_account_type","bank_account_number" FROM "suppliers" WHERE "id" = $1 AND "tenant_id" = $2',
      [id, actor.tenantId]
    )
    if (!rows.length) throw new NotFoundException('Proveedor no encontrado')
    await this.auditService.record({
      action: 'READ',
      resourceType: 'supplier_banking',
      resourceId: id,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: { code: rows[0].code, hasBanking: rows[0].bank_account_number !== null }
    })
    const r = rows[0]
    return { supplierId: id, bankName: r.bank_name, accountType: r.bank_account_type, accountNumber: r.bank_account_number }
  }

  async setBanking(id: string, dto: SupplierBankingRequestDto, actor: SupplierActor): Promise<Record<string, unknown>> {
    await this.auditService.audited(
      async manager => {
        const before = await this.lock(manager, id, actor)
        await manager.query(
          'UPDATE "suppliers" SET "bank_name" = $1, "bank_account_type" = $2, "bank_account_number" = $3 WHERE "id" = $4 AND "tenant_id" = $5',
          [dto.bankName.trim(), dto.accountType, dto.accountNumber, id, actor.tenantId]
        )
        return before
      },
      before => ({
        action: 'UPDATE',
        resourceType: 'supplier_banking',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        beforeSummary: { hadBanking: before.bank_account_number !== null },
        afterSummary: { bankName: dto.bankName.trim(), accountType: dto.accountType, accountLast4: dto.accountNumber.slice(-4) }
      })
    )
    return this.findById(id, actor)
  }

  // ── Contactos ────────────────────────────────────────────────────────────

  async listContacts(id: string, actor: SupplierActor): Promise<Array<Record<string, unknown>>> {
    await this.findById(id, actor)
    const rows: Row[] = await this.dataSource.query(
      'SELECT * FROM "supplier_contacts" WHERE "supplier_id" = $1 AND "tenant_id" = $2 ORDER BY "is_primary" DESC, "is_active" DESC, "name"',
      [id, actor.tenantId]
    )
    return rows.map(row => camelize(row))
  }

  async createContact(id: string, dto: CreateSupplierContactRequestDto, actor: SupplierActor): Promise<Record<string, unknown>> {
    if (!dto.email && !dto.phone) throw new BadRequestException('El contacto necesita correo o teléfono')
    const contactId = await this.auditService.audited(
      async manager => {
        await this.lock(manager, id, actor)
        if (dto.isPrimary)
          await manager.query('UPDATE "supplier_contacts" SET "is_primary" = false, "updated_at" = now() WHERE "supplier_id" = $1 AND "is_primary"', [
            id
          ])
        const rows: Row[] = await manager.query(
          `INSERT INTO "supplier_contacts" ("tenant_id","supplier_id","name","position","email","phone","is_primary") VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING "id"`,
          [
            actor.tenantId,
            id,
            dto.name.trim(),
            clean(dto.position),
            clean(dto.email)?.toLowerCase() ?? null,
            clean(dto.phone),
            dto.isPrimary ?? false
          ]
        )
        return String(rows[0].id)
      },
      contact => ({
        action: 'CREATE',
        resourceType: 'supplier_contact',
        resourceId: contact,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { supplierId: id, name: dto.name.trim() }
      })
    )
    return this.contact(contactId, id, actor)
  }

  async updateContact(id: string, contactId: string, dto: UpdateSupplierContactRequestDto, actor: SupplierActor): Promise<Record<string, unknown>> {
    await this.auditService.audited(
      async manager => {
        await this.lock(manager, id, actor)
        const rows: Row[] = await manager.query(
          'SELECT * FROM "supplier_contacts" WHERE "id" = $1 AND "supplier_id" = $2 AND "tenant_id" = $3 FOR UPDATE',
          [contactId, id, actor.tenantId]
        )
        if (!rows.length) throw new NotFoundException('Contacto no encontrado')
        const c = rows[0]
        const isActive = dto.isActive ?? Boolean(c.is_active)
        const isPrimary = isActive ? (dto.isPrimary ?? Boolean(c.is_primary)) : false
        const email = dto.email !== undefined ? (clean(dto.email)?.toLowerCase() ?? null) : (c.email as string | null)
        const phone = dto.phone !== undefined ? clean(dto.phone) : (c.phone as string | null)
        if (!email && !phone) throw new BadRequestException('El contacto necesita correo o teléfono')
        if (isPrimary && !c.is_primary)
          await manager.query('UPDATE "supplier_contacts" SET "is_primary" = false, "updated_at" = now() WHERE "supplier_id" = $1 AND "is_primary"', [
            id
          ])
        await manager.query(
          `UPDATE "supplier_contacts" SET "name" = $1, "position" = $2, "email" = $3, "phone" = $4, "is_primary" = $5, "is_active" = $6, "updated_at" = now() WHERE "id" = $7`,
          [dto.name?.trim() || c.name, dto.position !== undefined ? clean(dto.position) : c.position, email, phone, isPrimary, isActive, contactId]
        )
      },
      () => ({
        action: 'UPDATE',
        resourceType: 'supplier_contact',
        resourceId: contactId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        afterSummary: { supplierId: id, changed: Object.keys(dto) }
      })
    )
    return this.contact(contactId, id, actor)
  }

  private async contact(contactId: string, supplierId: string, actor: SupplierActor): Promise<Record<string, unknown>> {
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "supplier_contacts" WHERE "id" = $1 AND "supplier_id" = $2 AND "tenant_id" = $3', [
      contactId,
      supplierId,
      actor.tenantId
    ])
    if (!rows.length) throw new NotFoundException('Contacto no encontrado')
    return camelize(rows[0])
  }

  // ── Auxiliares ───────────────────────────────────────────────────────────

  private async lock(manager: EntityManager, id: string, actor: SupplierActor): Promise<Row> {
    const rows: Row[] = await manager.query('SELECT * FROM "suppliers" WHERE "id" = $1 AND "tenant_id" = $2 FOR UPDATE', [id, actor.tenantId])
    if (!rows.length) throw new NotFoundException('Proveedor no encontrado')
    return rows[0]
  }

  /** NIT colombiano: el dígito de verificación es obligatorio y debe cumplir el algoritmo DIAN (misma utilidad que Pagadores). */
  private resolveNit(rawNit: string, rawDv?: string): { nit: string; dv: string } {
    const parsed = parseNit(rawNit)
    if (!/^\d{6,15}$/.test(parsed.nit)) throw new BadRequestException('NIT inválido: se esperan entre 6 y 15 dígitos')
    if (rawDv && parsed.verificationDigit && rawDv !== parsed.verificationDigit)
      throw new BadRequestException('El dígito de verificación no coincide con el del NIT')
    const dv = rawDv ?? parsed.verificationDigit
    if (!dv) throw new BadRequestException('El dígito de verificación del NIT es obligatorio')
    if (!isValidNitVerificationDigit(parsed.nit, dv)) {
      throw new BadRequestException(`Dígito de verificación del NIT inválido (esperado ${computeNitVerificationDigit(parsed.nit)})`)
    }
    return { nit: parsed.nit, dv }
  }
}
