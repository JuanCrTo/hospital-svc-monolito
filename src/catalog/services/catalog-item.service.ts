import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource, EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { rowsOf } from 'src/payroll/utils/row.util'
import { EXPORT_COLUMNS, MAX_CATALOG_EXPORT_ROWS } from '../constants/catalog.constants'
import {
  CatalogItemExportQueryRequestDto,
  CatalogItemQueryRequestDto,
  ChangeCatalogItemStatusRequestDto,
  CreateCatalogItemRequestDto,
  UpdateCatalogItemRequestDto
} from '../dto/request/catalog-request.dto'
import { CatalogActor } from '../interfaces/catalog.interface'
import { mapHistory, mapItem } from '../mapper/catalog-response.mapper'
import { csvCell } from '../utils/csv.util'
import { clean, isPgCode } from '../utils/db-error.util'
import { CatalogTypeService } from './catalog-type.service'

type Row = Record<string, unknown>

const EFFECTIVE_SQL = (dateParam: string) =>
  `(i."is_active" AND i."valid_from" <= ${dateParam}::date AND (i."valid_to" IS NULL OR i."valid_to" >= ${dateParam}::date))`
const COLUMNS = `i.*, ${EFFECTIVE_SQL('CURRENT_DATE')} AS "is_effective"`

/**
 * Ítems de catálogo. La BD hace cumplir lo crítico (código único por tipo y hospital, patrón del tipo, sin borrar, identidad
 * inmutable, motivo al inactivar, historial inmutable); aquí se valida, se serializa el cambio de estado (FOR UPDATE + UPDATE
 * condicional) y se audita en la misma transacción. Los ítems globales del sistema son de solo lectura para los hospitales.
 */
@Injectable()
export class CatalogItemService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly types: CatalogTypeService
  ) {}

  // ── Altas y cambios ──────────────────────────────────────────────────────

  async create(typeCode: string, dto: CreateCatalogItemRequestDto, actor: CatalogActor): Promise<Record<string, unknown>> {
    const type = await this.types.findRow(typeCode, actor)
    if (!type.is_active) throw new ConflictException('El tipo de catálogo está inactivo y no admite ítems nuevos')
    const code = dto.code.trim().toUpperCase()
    const name = dto.name.trim()
    if (!name) throw new BadRequestException('El nombre es obligatorio')
    this.assertDates(dto.validFrom, dto.validTo)
    await this.assertCodePattern([code], type)
    try {
      const id = await this.auditService.audited(
        async manager => {
          await this.assertNoGlobalClash(manager, String(type.id), code)
          const rows: Row[] = await manager.query(
            `INSERT INTO "catalog_items" ("tenant_id","type_id","code","name","description","sort_order","valid_from","valid_to","created_by","updated_by")
             VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::date, CURRENT_DATE),$8,$9,$9) RETURNING "id"`,
            [
              actor.tenantId,
              type.id,
              code,
              name,
              clean(dto.description),
              dto.sortOrder ?? 0,
              dto.validFrom ?? null,
              dto.validTo ?? null,
              actor.userId
            ]
          )
          return String(rows[0].id)
        },
        itemId => ({
          action: 'CREATE',
          resourceType: 'catalog_item',
          resourceId: itemId,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          afterSummary: { type: typeCode, code, name, validFrom: dto.validFrom ?? null, validTo: dto.validTo ?? null }
        })
      )
      return await this.findById(typeCode, id, actor)
    } catch (error) {
      throw this.translate(error, code)
    }
  }

  async update(typeCode: string, id: string, dto: UpdateCatalogItemRequestDto, actor: CatalogActor): Promise<Record<string, unknown>> {
    const map: Array<[keyof UpdateCatalogItemRequestDto, string]> = [
      ['name', 'name'],
      ['description', 'description'],
      ['sortOrder', 'sort_order'],
      ['validFrom', 'valid_from'],
      ['validTo', 'valid_to']
    ]
    const sets: string[] = []
    const values: unknown[] = []
    for (const [key, column] of map) {
      if (dto[key] === undefined) continue
      let value: unknown = dto[key]
      if (typeof value === 'string' && key !== 'validFrom' && key !== 'validTo') value = clean(value)
      if (key === 'name' && value === null) throw new BadRequestException('El nombre no puede quedar vacío')
      values.push(value)
      sets.push(`"${column}" = $${values.length}`)
    }
    if (!sets.length) throw new BadRequestException('No hay cambios que aplicar')
    if (dto.validFrom !== undefined || dto.validTo !== undefined) this.assertDates(dto.validFrom, dto.validTo)
    await this.types.findRow(typeCode, actor)
    try {
      await this.auditService.audited(
        async manager => {
          const before = await this.lock(manager, typeCode, id, actor)
          if (before.tenant_id === null) throw new ConflictException('Los ítems globales del sistema no se pueden modificar')
          const merged = {
            from: dto.validFrom ?? isoOf(before.valid_from),
            to: dto.validTo === undefined ? isoOf(before.valid_to) : dto.validTo
          }
          this.assertDates(merged.from, merged.to ?? undefined)
          values.push(clean(dto.reason), actor.userId, id, actor.tenantId)
          const n = values.length
          await manager.query(
            `UPDATE "catalog_items" SET ${sets.join(', ')}, "change_reason" = $${n - 3}, "change_source" = 'manual', "change_import_id" = NULL, "updated_by" = $${n - 2}
             WHERE "id" = $${n - 1} AND "tenant_id" = $${n}`,
            values
          )
          return before
        },
        before => ({
          action: 'UPDATE',
          resourceType: 'catalog_item',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          beforeSummary: { type: typeCode, code: before.code, name: before.name },
          afterSummary: { changed: map.filter(([key]) => dto[key] !== undefined).map(([key]) => key), reason: clean(dto.reason) }
        })
      )
    } catch (error) {
      throw this.translate(error)
    }
    return this.findById(typeCode, id, actor)
  }

  /** Inactiva o reactiva (nunca se borra). UPDATE condicional al estado leído: dos cambios simultáneos no se pisan. */
  async setStatus(typeCode: string, id: string, dto: ChangeCatalogItemStatusRequestDto, actor: CatalogActor): Promise<Record<string, unknown>> {
    const reason = dto.reason.trim()
    if (!reason) throw new BadRequestException('El motivo es obligatorio')
    await this.types.findRow(typeCode, actor)
    await this.auditService.audited(
      async manager => {
        const item = await this.lock(manager, typeCode, id, actor)
        if (item.tenant_id === null) throw new ConflictException('Los ítems globales del sistema no se pueden modificar')
        if (item.is_active === dto.isActive) throw new ConflictException(`El ítem ya está ${dto.isActive ? 'activo' : 'inactivo'}`)
        const updated = rowsOf(
          await manager.query(
            `UPDATE "catalog_items" SET "is_active" = $1, "change_reason" = $2, "change_source" = 'manual', "change_import_id" = NULL, "updated_by" = $3
             WHERE "id" = $4 AND "tenant_id" = $5 AND "is_active" = $6 RETURNING "id"`,
            [dto.isActive, reason, actor.userId, id, actor.tenantId, item.is_active]
          )
        )
        if (updated.length !== 1) throw new ConflictException('El ítem fue modificado simultáneamente; recargue e intente de nuevo')
        return item
      },
      item => ({
        action: 'STATE_CHANGE',
        resourceType: 'catalog_item',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        beforeSummary: { type: typeCode, code: item.code, isActive: item.is_active },
        afterSummary: { isActive: dto.isActive, reason }
      })
    )
    return this.findById(typeCode, id, actor)
  }

  // ── Consultas ────────────────────────────────────────────────────────────

  async findById(typeCode: string, id: string, actor: CatalogActor): Promise<Record<string, unknown>> {
    const type = await this.types.findRow(typeCode, actor)
    const rows: Row[] = await this.dataSource.query(
      `SELECT ${COLUMNS} FROM "catalog_items" i WHERE i."id" = $1 AND i."type_id" = $2 AND (i."tenant_id" = $3 OR i."tenant_id" IS NULL)`,
      [id, type.id, actor.tenantId]
    )
    if (!rows.length) throw new NotFoundException('Ítem de catálogo no encontrado')
    return { ...mapItem(rows[0]), typeCode }
  }

  async list(
    typeCode: string,
    query: CatalogItemQueryRequestDto,
    actor: CatalogActor
  ): Promise<{ items: Array<Record<string, unknown>>; total: number; page: number; limit: number }> {
    const type = await this.types.findRow(typeCode, actor)
    const { where, params } = this.filters(String(type.id), query, actor)
    const page = query.page ?? 1
    const limit = query.limit ?? 50
    const total: Row[] = await this.dataSource.query(`SELECT count(*)::int AS n FROM "catalog_items" i WHERE ${where}`, params)
    const rows: Row[] = await this.dataSource.query(
      `SELECT ${COLUMNS} FROM "catalog_items" i WHERE ${where} ORDER BY i."sort_order", i."name", i."code" LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
      params
    )
    return { items: rows.map(row => ({ ...mapItem(row), typeCode })), total: Number(total[0].n), page, limit }
  }

  /** Punto de consulta para otros módulos: ¿es este código un ítem vigente del catálogo? */
  async validate(typeCode: string, code: string, on: string | undefined, actor: CatalogActor): Promise<Record<string, unknown>> {
    const type = await this.types.findRow(typeCode, actor)
    const normalized = code.trim().toUpperCase()
    const rows: Row[] = await this.dataSource.query(
      `SELECT ${COLUMNS} FROM "catalog_items" i
       WHERE i."type_id" = $1 AND i."code" = $2 AND (i."tenant_id" = $3 OR i."tenant_id" IS NULL)`,
      [type.id, normalized, actor.tenantId]
    )
    const item = rows[0]
    const reference = on ?? new Date().toISOString().slice(0, 10)
    const valid =
      Boolean(item) &&
      Boolean(type.is_active) &&
      Boolean(item.is_active) &&
      isoOf(item.valid_from) <= reference &&
      (item.valid_to === null || isoOf(item.valid_to) >= reference)
    return { type: typeCode, code: normalized, on: reference, valid, item: item ? { ...mapItem(item), typeCode } : null }
  }

  /** Para otros servicios dentro de SU transacción: exige que el código sea un ítem vigente (409 en español si no). */
  async assertActiveItem(manager: EntityManager, typeCode: string, code: string, on?: string): Promise<void> {
    await manager.query('SELECT catalog_assert_item($1, $2, COALESCE($3::date, CURRENT_DATE))', [typeCode, code, on ?? null])
  }

  async history(typeCode: string, id: string, actor: CatalogActor): Promise<Array<Record<string, unknown>>> {
    await this.findById(typeCode, id, actor)
    const rows: Row[] = await this.dataSource.query(
      `SELECT * FROM "catalog_item_history" WHERE "item_id" = $1 AND ("tenant_id" = $2 OR "tenant_id" IS NULL) ORDER BY "changed_at", "id"`,
      [id, actor.tenantId]
    )
    return rows.map(mapHistory)
  }

  /** CSV auditado de la búsqueda (con ítems globales si el alcance lo incluye). */
  async exportCsv(typeCode: string, query: CatalogItemExportQueryRequestDto, actor: CatalogActor): Promise<{ csv: string; rows: number }> {
    const type = await this.types.findRow(typeCode, actor)
    const { where, params } = this.filters(String(type.id), query, actor)
    const rows: Row[] = await this.dataSource.query(
      `SELECT i.* FROM "catalog_items" i WHERE ${where} ORDER BY i."sort_order", i."name", i."code" LIMIT ${MAX_CATALOG_EXPORT_ROWS}`,
      params
    )
    const body = rows.map(row => {
      const item = mapItem(row)
      return [item.code, item.name, item.description, item.sortOrder, item.validFrom, item.validTo, item.isActive, item.scope].map(csvCell).join(',')
    })
    await this.auditService.record({
      action: 'EXPORT',
      resourceType: 'catalog_item',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: {
        type: typeCode,
        rows: rows.length,
        filters: {
          q: query.q ?? null,
          active: query.active ?? null,
          effective: query.effective ?? null,
          effectiveOn: query.effectiveOn ?? null,
          scope: query.scope ?? 'all'
        }
      }
    })
    return { csv: [EXPORT_COLUMNS.join(','), ...body].join('\n') + '\n', rows: rows.length }
  }

  // ── Auxiliares (también los usa la importación) ──────────────────────────

  private filters(typeId: string, query: CatalogItemExportQueryRequestDto, actor: CatalogActor): { where: string; params: unknown[] } {
    const params: unknown[] = [typeId, actor.tenantId]
    const where = ['i."type_id" = $1']
    const scope = query.scope ?? 'all'
    where.push(
      scope === 'global'
        ? '($2::uuid IS NOT NULL AND i."tenant_id" IS NULL)'
        : scope === 'hospital'
          ? 'i."tenant_id" = $2'
          : '(i."tenant_id" = $2 OR i."tenant_id" IS NULL)'
    )
    if (query.q?.trim()) {
      params.push(`%${query.q.trim().replace(/[\\%_]/g, m => `\\${m}`)}%`)
      where.push(`(i."code" ILIKE $${params.length} OR i."name" ILIKE $${params.length} OR i."description" ILIKE $${params.length})`)
    }
    if (query.active !== undefined) where.push(`i."is_active" = ${query.active ? 'true' : 'false'}`)
    if (query.effectiveOn) {
      params.push(query.effectiveOn)
      where.push(EFFECTIVE_SQL(`$${params.length}`))
    } else if (query.effective) where.push(EFFECTIVE_SQL('CURRENT_DATE'))
    return { where: where.join(' AND '), params }
  }

  private async lock(manager: EntityManager, typeCode: string, id: string, actor: CatalogActor): Promise<Row> {
    const rows: Row[] = await manager.query(
      `SELECT i.* FROM "catalog_items" i JOIN "catalog_types" t ON t."id" = i."type_id"
       WHERE i."id" = $1 AND t."code" = $2 AND (t."tenant_id" = $3 OR t."tenant_id" IS NULL) AND (i."tenant_id" = $3 OR i."tenant_id" IS NULL) FOR UPDATE OF i`,
      [id, typeCode, actor.tenantId]
    )
    if (!rows.length) throw new NotFoundException('Ítem de catálogo no encontrado')
    return rows[0]
  }

  /** El código debe cumplir el patrón del tipo, evaluado por la misma BD que lo hace cumplir. */
  async assertCodePattern(codes: string[], type: Row, rowNumbers?: number[]): Promise<void> {
    const rows: Array<{ code: string; ord: number }> = await this.dataSource.query(
      `SELECT c AS code, o::int AS ord FROM unnest($1::text[]) WITH ORDINALITY AS u(c, o) WHERE c !~ $2`,
      [codes, type.code_pattern]
    )
    if (!rows.length) return
    const first = rows[0]
    const where = rowNumbers ? `Fila ${rowNumbers[first.ord - 1]}: ` : ''
    throw new BadRequestException(`${where}el código «${first.code}» no cumple el patrón del catálogo (${String(type.code_pattern)})`)
  }

  private async assertNoGlobalClash(manager: EntityManager, typeId: string, code: string): Promise<void> {
    const rows: Row[] = await manager.query('SELECT 1 FROM "catalog_items" WHERE "type_id" = $1 AND "code" = $2 AND "tenant_id" IS NULL', [
      typeId,
      code
    ])
    if (rows.length) throw new ConflictException(`El código ${code} ya existe como ítem global del sistema en este catálogo`)
  }

  private assertDates(from?: string, to?: string | null): void {
    if (from && to && to < from) throw new BadRequestException('El fin de vigencia no puede ser anterior al inicio')
  }

  private translate(error: unknown, code?: string): unknown {
    if (isPgCode(error, '23505')) return new ConflictException(`Ya existe un ítem con el código ${code ?? ''} en este catálogo`.replace('  ', ' '))
    if (isPgCode(error, '23514')) return new BadRequestException('Datos inválidos: revise el código, el nombre y las fechas de vigencia')
    return error
  }
}

export function isoOf(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
  }
  return String(value).slice(0, 10)
}
