import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { INDICATOR_PERMISSIONS } from '../constants/indicator.constants'
import { CreateTargetRequestDto, EffectiveTargetQueryRequestDto, TargetQueryRequestDto } from '../dto/request/indicator-request.dto'
import { IndicatorActor, Row } from '../interfaces/indicator.interface'
import { camelize, dbCode, isoDate, rethrowDb, validDate } from '../utils/indicator.util'
import { IndicatorScopeService } from './indicator-scope.service'

const NUMERIC = ['greenThreshold', 'yellowThreshold', 'targetValue']
const map = (row: Row): Row => {
  const t = camelize(row, NUMERIC)
  t.validFrom = isoDate(t.validFrom)
  return t
}

/** Metas y umbrales por hospital/sede con vigencia. Solo se insertan: el historial es inmutable. */
@Injectable()
export class IndicatorTargetService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly scope: IndicatorScopeService
  ) {}

  async create(dto: CreateTargetRequestDto, actor: IndicatorActor): Promise<Row> {
    if (!validDate(dto.validFrom)) throw new BadRequestException('La fecha de vigencia no es válida')
    if (dto.facilityId) {
      const allowed = await this.scope.authorizedFacilities(actor, INDICATOR_PERMISSIONS.WRITE)
      if (!allowed.includes(dto.facilityId.toLowerCase())) throw new ForbiddenException('No tiene acceso a la sede indicada')
    }
    const [definition] = await this.dataSource.query('SELECT 1 FROM "indicator_definitions" WHERE "id" = $1 AND "tenant_id" = $2', [
      dto.definitionId,
      actor.tenantId
    ])
    if (!definition) throw new NotFoundException('Indicador no encontrado')
    try {
      const row = await this.auditService.audited(
        async manager => {
          const [created] = await manager.query(
            `INSERT INTO "indicator_targets" ("tenant_id","definition_id","facility_id","valid_from","green_threshold","yellow_threshold","target_value","notes","created_by")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
            [
              actor.tenantId,
              dto.definitionId,
              dto.facilityId ?? null,
              dto.validFrom,
              dto.greenThreshold,
              dto.yellowThreshold,
              dto.targetValue ?? null,
              dto.notes?.trim() || null,
              actor.userId
            ]
          )
          return created as Row
        },
        created => ({
          action: 'CREATE',
          resourceType: 'indicator_target',
          resourceId: String(created.id),
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: {
            definitionId: dto.definitionId,
            scopeFacilityId: dto.facilityId ?? null,
            validFrom: dto.validFrom,
            greenThreshold: dto.greenThreshold,
            yellowThreshold: dto.yellowThreshold
          }
        })
      )
      return map(row)
    } catch (error) {
      if (dbCode(error) === '23505') throw new ConflictException('Ya existe una meta para ese indicador, alcance y fecha de vigencia')
      if (dbCode(error) === '23503') throw new NotFoundException('La definición o la sede no existe en este hospital')
      return rethrowDb(error)
    }
  }

  async history(query: TargetQueryRequestDto, actor: IndicatorActor): Promise<Row[]> {
    const params: unknown[] = [actor.tenantId]
    let where = '"tenant_id" = $1'
    if (query.definitionId) where += ` AND "definition_id" = $${params.push(query.definitionId)}`
    if (query.facilityId === 'hospital') where += ' AND "facility_id" IS NULL'
    else if (query.facilityId) where += ` AND "facility_id" = $${params.push(query.facilityId)}`
    const rows: Row[] = await this.dataSource.query(
      `SELECT * FROM "indicator_targets" WHERE ${where} ORDER BY "valid_from" DESC, "created_at" DESC LIMIT 500`,
      params
    )
    return rows.map(map)
  }

  /** Meta vigente a una fecha: la de la sede antes que la del hospital, la de vigencia más reciente. */
  async effective(query: EffectiveTargetQueryRequestDto, actor: IndicatorActor): Promise<Row> {
    if (!validDate(query.date)) throw new BadRequestException('La fecha no es válida')
    const facilityId = query.facilityId ?? actor.facilityId
    const [row]: Row[] = await this.dataSource.query(
      `SELECT * FROM "indicator_targets"
        WHERE "tenant_id" = $1 AND "definition_id" = $2 AND "valid_from" <= $3::date AND ("facility_id" = $4 OR "facility_id" IS NULL)
        ORDER BY ("facility_id" IS NOT NULL) DESC, "valid_from" DESC LIMIT 1`,
      [actor.tenantId, query.definitionId, query.date, facilityId]
    )
    if (!row) throw new NotFoundException('No hay una meta vigente para ese indicador en la fecha indicada')
    return map(row)
  }
}
