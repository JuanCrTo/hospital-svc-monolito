import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { CreateDefinitionRequestDto, UpdateDefinitionRequestDto } from '../dto/request/indicator-request.dto'
import { IndicatorActor, Row } from '../interfaces/indicator.interface'
import { camelize, dbCode, rethrowDb, rowsOf } from '../utils/indicator.util'
import { IndicatorSourceService, SOURCES } from './indicator-source.service'

/** Definiciones de indicadores (código, fuente cerrada, unidad, sentido). Se inactivan, no se borran. */
@Injectable()
export class IndicatorDefinitionService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly sources: IndicatorSourceService
  ) {}

  async listSources(): Promise<Array<Record<string, unknown>>> {
    const availability = await this.dataSource.transaction(manager => this.sources.availability(manager))
    return this.sources.list().map(s => ({ ...s, available: availability[s.code] }))
  }

  async create(dto: CreateDefinitionRequestDto, actor: IndicatorActor): Promise<Row> {
    const name = dto.name.trim()
    if (!name) throw new BadRequestException('El nombre es obligatorio')
    const info = SOURCES[dto.source]
    try {
      const row = await this.auditService.audited(
        async manager => {
          const [created] = await manager.query(
            `INSERT INTO "indicator_definitions" ("tenant_id","code","name","description","source","unit","good_direction","is_financial","created_by")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
            [
              actor.tenantId,
              dto.code,
              name,
              dto.description?.trim() || null,
              dto.source,
              dto.unit ?? info.unit,
              dto.goodDirection,
              info.financial,
              actor.userId
            ]
          )
          return created as Row
        },
        created => ({
          action: 'CREATE',
          resourceType: 'indicator_definition',
          resourceId: String(created.id),
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: { code: dto.code, source: dto.source, goodDirection: dto.goodDirection }
        })
      )
      return camelize(row)
    } catch (error) {
      if (dbCode(error) === '23505') throw new ConflictException('Ya existe un indicador con ese código en el hospital')
      return rethrowDb(error)
    }
  }

  async list(query: { active?: boolean; source?: string }, actor: IndicatorActor): Promise<Row[]> {
    const params: unknown[] = [actor.tenantId]
    let where = '"tenant_id" = $1'
    if (query.active !== undefined) where += ` AND "active" = $${params.push(query.active)}`
    if (query.source) where += ` AND "source" = $${params.push(query.source)}`
    const rows: Row[] = await this.dataSource.query(`SELECT * FROM "indicator_definitions" WHERE ${where} ORDER BY "code" LIMIT 500`, params)
    return rows.map(r => camelize(r))
  }

  async findOne(id: string, actor: IndicatorActor): Promise<Row> {
    const [row]: Row[] = await this.dataSource.query('SELECT * FROM "indicator_definitions" WHERE "id" = $1 AND "tenant_id" = $2', [
      id,
      actor.tenantId
    ])
    if (!row) throw new NotFoundException('Indicador no encontrado')
    return camelize(row)
  }

  async update(id: string, dto: UpdateDefinitionRequestDto, actor: IndicatorActor): Promise<Row> {
    const sets: string[] = []
    const params: unknown[] = []
    if (dto.name !== undefined) {
      if (!dto.name.trim()) throw new BadRequestException('El nombre no puede quedar vacío')
      sets.push(`"name" = $${params.push(dto.name.trim())}`)
    }
    if (dto.description !== undefined) sets.push(`"description" = $${params.push(dto.description.trim() || null)}`)
    if (dto.active !== undefined) sets.push(`"active" = $${params.push(dto.active)}`)
    if (!sets.length) throw new BadRequestException('No hay cambios para aplicar')
    try {
      const result = await this.auditService.audited(
        async manager => {
          const [before]: Row[] = await manager.query('SELECT * FROM "indicator_definitions" WHERE "id" = $1 AND "tenant_id" = $2 FOR UPDATE', [
            id,
            actor.tenantId
          ])
          if (!before) throw new NotFoundException('Indicador no encontrado')
          const [after] = rowsOf(
            await manager.query(
              `UPDATE "indicator_definitions" SET ${sets.join(', ')} WHERE "id" = $${params.push(id)} AND "tenant_id" = $${params.push(actor.tenantId)} RETURNING *`,
              params
            )
          )
          return { before, after }
        },
        ({ before, after }) => ({
          action: 'UPDATE',
          resourceType: 'indicator_definition',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          beforeSummary: { name: before.name, active: before.active },
          afterSummary: { name: after.name, active: after.active }
        })
      )
      return camelize(result.after)
    } catch (error) {
      return rethrowDb(error)
    }
  }
}
