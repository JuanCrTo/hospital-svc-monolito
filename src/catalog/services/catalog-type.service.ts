import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { DEFAULT_CODE_PATTERN, RESERVED_TYPE_CODES } from '../constants/catalog.constants'
import { CatalogTypeQueryRequestDto, CreateCatalogTypeRequestDto, UpdateCatalogTypeRequestDto } from '../dto/request/catalog-request.dto'
import { CatalogActor } from '../interfaces/catalog.interface'
import { mapType } from '../mapper/catalog-response.mapper'
import { clean, isPgCode } from '../utils/db-error.util'

type Row = Record<string, unknown>

const COUNTS = `
  (SELECT count(*) FROM "catalog_items" i WHERE i."type_id" = t."id" AND (i."tenant_id" = $1 OR i."tenant_id" IS NULL))::int AS "item_count",
  (SELECT count(*) FROM "catalog_items" i WHERE i."type_id" = t."id" AND i."is_active" AND (i."tenant_id" = $1 OR i."tenant_id" IS NULL))::int AS "active_item_count"
`

/** Tipos de catálogo: los de sistema son globales e inmutables (solo reciben ítems); cada hospital puede crear los suyos. */
@Injectable()
export class CatalogTypeService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async list(query: CatalogTypeQueryRequestDto, actor: CatalogActor): Promise<Array<Record<string, unknown>>> {
    const params: unknown[] = [actor.tenantId]
    const where = ['(t."tenant_id" = $1 OR t."tenant_id" IS NULL)']
    if (query.q?.trim()) {
      params.push(`%${query.q.trim().replace(/[\\%_]/g, m => `\\${m}`)}%`)
      where.push(`(t."code" ILIKE $${params.length} OR t."name" ILIKE $${params.length})`)
    }
    if (query.system !== undefined) where.push(`t."is_system" = ${query.system ? 'true' : 'false'}`)
    if (query.active !== undefined) where.push(`t."is_active" = ${query.active ? 'true' : 'false'}`)
    const rows: Row[] = await this.dataSource.query(
      `SELECT t.*, ${COUNTS} FROM "catalog_types" t WHERE ${where.join(' AND ')} ORDER BY t."is_system" DESC, t."name", t."code"`,
      params
    )
    return rows.map(mapType)
  }

  /** Resuelve un tipo por código: del hospital o del sistema. */
  async findRow(code: string, actor: CatalogActor): Promise<Row> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT t.*, ${COUNTS} FROM "catalog_types" t WHERE t."code" = $2 AND (t."tenant_id" = $1 OR t."tenant_id" IS NULL)`,
      [actor.tenantId, code]
    )
    if (!rows.length) throw new NotFoundException('Tipo de catálogo no encontrado')
    return rows[0]
  }

  async get(code: string, actor: CatalogActor): Promise<Record<string, unknown>> {
    return mapType(await this.findRow(code, actor))
  }

  async create(dto: CreateCatalogTypeRequestDto, actor: CatalogActor): Promise<Record<string, unknown>> {
    if (RESERVED_TYPE_CODES.includes(dto.code)) throw new BadRequestException(`El código «${dto.code}» está reservado`)
    const name = dto.name.trim()
    if (!name) throw new BadRequestException('El nombre es obligatorio')
    const pattern = dto.codePattern ?? DEFAULT_CODE_PATTERN
    try {
      await this.dataSource.query(`SELECT '' ~ $1`, [pattern])
    } catch {
      throw new BadRequestException('El patrón de códigos no es una expresión regular válida')
    }
    try {
      await this.auditService.audited(
        async manager => {
          const rows: Row[] = await manager.query(
            `INSERT INTO "catalog_types" ("tenant_id","code","name","description","is_system","code_pattern","created_by")
             VALUES ($1,$2,$3,$4,false,$5,$6) RETURNING "id"`,
            [actor.tenantId, dto.code, name, clean(dto.description), pattern, actor.userId]
          )
          return String(rows[0].id)
        },
        typeId => ({
          action: 'CREATE',
          resourceType: 'catalog_type',
          resourceId: typeId,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          afterSummary: { code: dto.code, name, codePattern: pattern }
        })
      )
      return await this.get(dto.code, actor)
    } catch (error) {
      if (isPgCode(error, '23505')) throw new ConflictException(`Ya existe un tipo de catálogo con el código «${dto.code}» en este hospital`)
      throw error
    }
  }

  async update(code: string, dto: UpdateCatalogTypeRequestDto, actor: CatalogActor): Promise<Record<string, unknown>> {
    const type = await this.findRow(code, actor)
    if (type.is_system) throw new ConflictException('Los tipos de catálogo del sistema no se pueden modificar; solo se les agregan ítems')
    const sets: string[] = []
    const values: unknown[] = []
    if (dto.name !== undefined) {
      if (!dto.name.trim()) throw new BadRequestException('El nombre no puede quedar vacío')
      values.push(dto.name.trim())
      sets.push(`"name" = $${values.length}`)
    }
    if (dto.description !== undefined) {
      values.push(clean(dto.description))
      sets.push(`"description" = $${values.length}`)
    }
    if (dto.isActive !== undefined) {
      values.push(dto.isActive)
      sets.push(`"is_active" = $${values.length}`)
    }
    if (!sets.length) throw new BadRequestException('No hay cambios que aplicar')
    await this.auditService.audited(
      async manager => {
        const locked: Row[] = await manager.query('SELECT * FROM "catalog_types" WHERE "id" = $1 AND "tenant_id" = $2 FOR UPDATE', [
          type.id,
          actor.tenantId
        ])
        if (!locked.length) throw new NotFoundException('Tipo de catálogo no encontrado')
        values.push(type.id, actor.tenantId)
        await manager.query(
          `UPDATE "catalog_types" SET ${sets.join(', ')} WHERE "id" = $${values.length - 1} AND "tenant_id" = $${values.length}`,
          values
        )
        return locked[0]
      },
      before => ({
        action: dto.isActive !== undefined && dto.isActive !== before.is_active ? 'STATE_CHANGE' : 'UPDATE',
        resourceType: 'catalog_type',
        resourceId: String(type.id),
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        beforeSummary: { name: before.name, isActive: before.is_active },
        afterSummary: { changed: Object.keys(dto), isActive: dto.isActive ?? before.is_active }
      })
    )
    return this.get(code, actor)
  }
}
