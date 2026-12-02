import { BadRequestException, ConflictException, Injectable } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { DataSource, EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { IMPORT_COLUMNS, MAX_IMPORT_ERRORS_REPORTED, MAX_IMPORT_ROWS } from '../constants/catalog.constants'
import { ImportCatalogItemsRequestDto } from '../dto/request/catalog-request.dto'
import { CatalogActor } from '../interfaces/catalog.interface'
import { parseCsv, undoNeutralization } from '../utils/csv.util'
import { isPgCode } from '../utils/db-error.util'
import { isoOf } from './catalog-item.service'
import { CatalogTypeService } from './catalog-type.service'

type Row = Record<string, unknown>

interface ParsedRow {
  line: number
  code: string
  name: string
  description: string | null
  sortOrder: number
  validFrom: string | null
  validTo: string | null
}

interface Plan {
  create: ParsedRow[]
  update: Array<ParsedRow & { id: string }>
  unchanged: number
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const validDate = (value: string): boolean =>
  ISO_DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value)

/**
 * Importación CSV de ítems del hospital: todo o nada. Se validan TODAS las filas (formato, patrón del tipo en la BD, duplicados,
 * choques con ítems globales) y se informan los errores por fila; si todo es válido se crean los códigos nuevos y se actualizan
 * los existentes dentro de una sola transacción con bloqueo por catálogo y hospital. Repetir el mismo archivo no cambia nada.
 */
@Injectable()
export class CatalogImportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly types: CatalogTypeService
  ) {}

  async import(typeCode: string, dto: ImportCatalogItemsRequestDto, actor: CatalogActor): Promise<Record<string, unknown>> {
    const type = await this.types.findRow(typeCode, actor)
    if (!type.is_active) throw new ConflictException('El tipo de catálogo está inactivo y no admite ítems nuevos')
    const rows = this.parse(dto.csv)
    const errors: string[] = []
    const typeId = String(type.id)

    if (dto.dryRun) {
      const plan = await this.plan(this.dataSource.manager, typeId, type, rows, actor, errors)
      return this.summary(typeCode, rows.length, plan, errors, true, null)
    }

    const sha = createHash('sha256').update(dto.csv).digest('hex')
    try {
      return await this.auditService.audited(
        async manager => {
          await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`catalog-import:${actor.tenantId}:${typeId}`])
          const plan = await this.plan(manager, typeId, type, rows, actor, errors)
          if (errors.length) throw new BadRequestException(this.errorMessages(errors))
          const inserted: Row[] = await manager.query(
            `INSERT INTO "catalog_imports" ("tenant_id","type_id","imported_by","file_sha256","rows_total","created_count","updated_count","unchanged_count")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING "id"`,
            [actor.tenantId, typeId, actor.userId, sha, rows.length, plan.create.length, plan.update.length, plan.unchanged]
          )
          const importId = String(inserted[0].id)
          for (const row of plan.create) {
            await manager.query(
              `INSERT INTO "catalog_items" ("tenant_id","type_id","code","name","description","sort_order","valid_from","valid_to","created_by","updated_by",
                                            "change_reason","change_source","change_import_id")
               VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::date, CURRENT_DATE),$8,$9,$9,'Importación CSV','import',$10)`,
              [actor.tenantId, typeId, row.code, row.name, row.description, row.sortOrder, row.validFrom, row.validTo, actor.userId, importId]
            )
          }
          for (const row of plan.update) {
            await manager.query(
              `UPDATE "catalog_items" SET "name" = $1, "description" = $2, "sort_order" = $3, "valid_from" = COALESCE($4::date, "valid_from"), "valid_to" = $5,
                      "change_reason" = 'Importación CSV', "change_source" = 'import', "change_import_id" = $6, "updated_by" = $7
               WHERE "id" = $8 AND "tenant_id" = $9`,
              [row.name, row.description, row.sortOrder, row.validFrom, row.validTo, importId, actor.userId, row.id, actor.tenantId]
            )
          }
          return this.summary(typeCode, rows.length, plan, [], false, importId)
        },
        result => ({
          action: 'CREATE',
          resourceType: 'catalog_import',
          resourceId: String(result.importId),
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          afterSummary: {
            type: typeCode,
            rows: result.rows,
            created: result.created,
            updated: result.updated,
            unchanged: result.unchanged,
            sha256: sha
          }
        })
      )
    } catch (error) {
      if (isPgCode(error, '23505')) throw new ConflictException('Otra operación creó alguno de los códigos al mismo tiempo; reintente la importación')
      throw error
    }
  }

  // ── Interno ──────────────────────────────────────────────────────────────

  private summary(typeCode: string, total: number, plan: Plan, errors: string[], dryRun: boolean, importId: string | null): Record<string, unknown> {
    return {
      type: typeCode,
      dryRun,
      importId,
      rows: total,
      created: plan.create.length,
      updated: plan.update.length,
      unchanged: plan.unchanged,
      valid: errors.length === 0,
      errors: errors.slice(0, MAX_IMPORT_ERRORS_REPORTED),
      errorCount: errors.length
    }
  }

  private errorMessages(errors: string[]): string[] {
    const shown = errors.slice(0, MAX_IMPORT_ERRORS_REPORTED)
    const rest = errors.length - shown.length
    return [`La importación se rechazó completa: ${errors.length} error(es)`, ...shown, ...(rest > 0 ? [`… y ${rest} más`] : [])]
  }

  private parse(csv: string): ParsedRow[] {
    let cells: string[][]
    try {
      cells = parseCsv(csv)
    } catch (error) {
      throw new BadRequestException((error as Error).message)
    }
    if (cells.length < 2) throw new BadRequestException('El CSV debe tener un encabezado y al menos una fila')
    const header = cells[0].map(h => h.trim().toLowerCase())
    const unknown = header.filter(h => !(IMPORT_COLUMNS as readonly string[]).includes(h))
    if (unknown.length) throw new BadRequestException(`Columnas no reconocidas: ${unknown.join(', ')}. Se esperan: ${IMPORT_COLUMNS.join(', ')}`)
    if (new Set(header).size !== header.length) throw new BadRequestException('El encabezado repite columnas')
    if (!header.includes('code') || !header.includes('name')) throw new BadRequestException('El encabezado debe incluir las columnas code y name')
    if (cells.length - 1 > MAX_IMPORT_ROWS) throw new BadRequestException(`Máximo ${MAX_IMPORT_ROWS} filas por importación`)

    const errors: string[] = []
    const out: ParsedRow[] = []
    const seen = new Map<string, number>()
    cells.slice(1).forEach((line, index) => {
      const lineNo = index + 2
      const get = (column: string): string => {
        const i = header.indexOf(column)
        return i < 0 ? '' : undoNeutralization((line[i] ?? '').trim())
      }
      if (line.length > header.length) {
        errors.push(`Fila ${lineNo}: tiene más celdas que el encabezado`)
        return
      }
      const code = get('code').toUpperCase()
      const name = get('name')
      const description = get('description') || null
      const order = get('sort_order')
      const from = get('valid_from')
      const to = get('valid_to')
      if (!code) errors.push(`Fila ${lineNo}: el código es obligatorio`)
      else if (code.length > 40) errors.push(`Fila ${lineNo}: el código excede 40 caracteres`)
      if (!name) errors.push(`Fila ${lineNo}: el nombre es obligatorio`)
      else if (name.length > 200) errors.push(`Fila ${lineNo}: el nombre excede 200 caracteres`)
      if (description && description.length > 500) errors.push(`Fila ${lineNo}: la descripción excede 500 caracteres`)
      if (order && !/^-?\d{1,6}$/.test(order)) errors.push(`Fila ${lineNo}: sort_order debe ser un entero`)
      else if (order && Math.abs(Number(order)) > 100000) errors.push(`Fila ${lineNo}: sort_order fuera de rango (±100000)`)
      if (from && !validDate(from)) errors.push(`Fila ${lineNo}: valid_from debe ser una fecha AAAA-MM-DD`)
      if (to && !validDate(to)) errors.push(`Fila ${lineNo}: valid_to debe ser una fecha AAAA-MM-DD`)
      if (from && to && validDate(from) && validDate(to) && to < from) errors.push(`Fila ${lineNo}: valid_to es anterior a valid_from`)
      if (code) {
        const previous = seen.get(code)
        if (previous) errors.push(`Fila ${lineNo}: el código ${code} está repetido (fila ${previous})`)
        else seen.set(code, lineNo)
      }
      out.push({ line: lineNo, code, name, description, sortOrder: order ? Number(order) : 0, validFrom: from || null, validTo: to || null })
    })
    if (errors.length) throw new BadRequestException(this.errorMessages(errors))
    return out
  }

  private async plan(manager: EntityManager, typeId: string, type: Row, rows: ParsedRow[], actor: CatalogActor, errors: string[]): Promise<Plan> {
    // Patrón del tipo: lo evalúa la BD (la misma que lo hace cumplir por trigger).
    const bad: Array<{ ord: number }> = await manager.query(`SELECT o::int AS ord FROM unnest($1::text[]) WITH ORDINALITY AS u(c, o) WHERE c !~ $2`, [
      rows.map(r => r.code),
      type.code_pattern
    ])
    for (const { ord } of bad) {
      const r = rows[ord - 1]
      errors.push(`Fila ${r.line}: el código «${r.code}» no cumple el patrón del catálogo (${String(type.code_pattern)})`)
    }
    const existing: Row[] = await manager.query(
      `SELECT * FROM "catalog_items" WHERE "type_id" = $1 AND "code" = ANY($2) AND ("tenant_id" = $3 OR "tenant_id" IS NULL)`,
      [typeId, rows.map(r => r.code), actor.tenantId]
    )
    const byCode = new Map(existing.map(e => [String(e.code), e]))
    const plan: Plan = { create: [], update: [], unchanged: 0 }
    for (const row of rows) {
      const current = byCode.get(row.code)
      if (!current) {
        plan.create.push(row)
        continue
      }
      if (current.tenant_id === null) {
        errors.push(`Fila ${row.line}: el código ${row.code} es un ítem global del sistema y no se puede modificar`)
        continue
      }
      const nextFrom = row.validFrom ?? isoOf(current.valid_from)
      const nextTo = row.validTo ?? ''
      if (nextTo && nextTo < nextFrom) {
        errors.push(`Fila ${row.line}: valid_to es anterior a la fecha de inicio vigente (${nextFrom})`)
        continue
      }
      const same =
        current.name === row.name &&
        (current.description ?? null) === row.description &&
        Number(current.sort_order) === row.sortOrder &&
        isoOf(current.valid_from) === nextFrom &&
        isoOf(current.valid_to) === nextTo
      if (same) plan.unchanged++
      else plan.update.push({ ...row, id: String(current.id) })
    }
    return plan
  }
}
