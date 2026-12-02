import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { DEFAULT_PAGE_SIZE, INDICATOR_PERMISSIONS, IndicatorSource, MAX_PERIOD_DAYS, MAX_SERIES_POINTS } from '../constants/indicator.constants'
import { AlertQueryRequestDto, RunSnapshotsRequestDto, SeriesQueryRequestDto, SnapshotQueryRequestDto } from '../dto/request/indicator-request.dto'
import { Direction, IndicatorActor, Row } from '../interfaces/indicator.interface'
import { camelize, computeTrend, csvCell, daysBetween, isoDate, rethrowDb, validDate } from '../utils/indicator.util'
import { IndicatorScopeService } from './indicator-scope.service'
import { IndicatorSourceService } from './indicator-source.service'

const NUMERIC = ['value', 'numerator', 'denominator', 'greenThreshold', 'yellowThreshold']
const MAX_EXPORT_ROWS = 5000
export const mapSnapshot = (row: Row): Row => {
  const s = camelize(row, NUMERIC)
  s.periodStart = isoDate(s.periodStart)
  s.periodEnd = isoDate(s.periodEnd)
  return s
}

/** Cálculo idempotente de valores por periodo, lecturas (lista, serie con tendencia, alertas en rojo) y exportación. */
@Injectable()
export class IndicatorSnapshotService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly scope: IndicatorScopeService,
    private readonly sources: IndicatorSourceService
  ) {}

  private assertPeriod(from: string, to: string): void {
    if (!validDate(from) || !validDate(to)) throw new BadRequestException('Las fechas del periodo no son válidas (AAAA-MM-DD)')
    if (to < from) throw new BadRequestException('El fin del periodo no puede ser anterior al inicio')
    if (daysBetween(from, to) > MAX_PERIOD_DAYS) throw new BadRequestException(`El periodo no puede superar ${MAX_PERIOD_DAYS} días`)
  }

  async run(dto: RunSnapshotsRequestDto, actor: IndicatorActor): Promise<Row> {
    this.assertPeriod(dto.periodStart, dto.periodEnd)
    const facilityIds = await this.scope.resolveFacilities(dto.facilityId, actor, INDICATOR_PERMISSIONS.RUN)
    const money = new Set(await this.scope.moneyFacilities(actor))
    const params: unknown[] = [actor.tenantId]
    let where = '"tenant_id" = $1 AND "active"'
    if (dto.definitionIds?.length) where += ` AND "id" = ANY($${params.push(dto.definitionIds)}::uuid[])`
    const defs: Row[] = await this.dataSource.query(`SELECT * FROM "indicator_definitions" WHERE ${where} ORDER BY "code"`, params)
    if (dto.definitionIds?.length) {
      const missing = dto.definitionIds.filter(id => !defs.some(d => d.id === id.toLowerCase()))
      if (missing.length) throw new NotFoundException('Alguna definición no existe o está inactiva')
    }
    try {
      return await this.auditService.audited(
        async manager => {
          const created: Row[] = []
          const existing: Row[] = []
          const skipped: Row[] = []
          for (const def of defs) {
            const available = await this.sources.available(manager, def.source as IndicatorSource)
            for (const facilityId of facilityIds) {
              const key = { definitionId: def.id, code: def.code, facilityId }
              if (def.is_financial && !money.has(facilityId)) {
                skipped.push({ ...key, reason: 'Se requiere el permiso report:financial en la sede' })
                continue
              }
              if (!available) {
                skipped.push({ ...key, reason: 'La fuente depende de módulos que no están instalados' })
                continue
              }
              const find = async (): Promise<Row | undefined> =>
                (
                  await manager.query(
                    `SELECT * FROM "indicator_snapshots" WHERE "definition_id" = $1 AND "facility_id" = $2 AND "period_start" = $3 AND "period_end" = $4`,
                    [def.id, facilityId, dto.periodStart, dto.periodEnd]
                  )
                )[0]
              const prior = await find()
              if (prior) {
                existing.push(mapSnapshot(prior))
                continue
              }
              const result = await this.sources.compute(
                manager,
                def.source as IndicatorSource,
                actor.tenantId,
                facilityId,
                dto.periodStart,
                dto.periodEnd
              )
              // El estado y la meta los resuelve la BD (trigger); ON CONFLICT hace idempotente la carrera entre ejecuciones.
              const inserted: Row[] = await manager.query(
                `INSERT INTO "indicator_snapshots" ("tenant_id","definition_id","facility_id","period_start","period_end","value","numerator","denominator","good_direction","status","calculated_by")
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'no_data',$10)
                 ON CONFLICT ("definition_id","facility_id","period_start","period_end") DO NOTHING RETURNING *`,
                [
                  actor.tenantId,
                  def.id,
                  facilityId,
                  dto.periodStart,
                  dto.periodEnd,
                  result.value,
                  result.numerator,
                  result.denominator,
                  def.good_direction,
                  actor.userId
                ]
              )
              if (inserted.length) created.push(mapSnapshot(inserted[0]))
              else {
                const again = await find()
                if (again) existing.push(mapSnapshot(again))
              }
            }
          }
          return { periodStart: dto.periodStart, periodEnd: dto.periodEnd, created, existing, skipped }
        },
        result => ({
          action: 'CREATE',
          resourceType: 'indicator_snapshot_run',
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: {
            periodStart: dto.periodStart,
            periodEnd: dto.periodEnd,
            facilityIds,
            created: result.created.length,
            existing: result.existing.length,
            skipped: result.skipped.length
          }
        })
      )
    } catch (error) {
      return rethrowDb(error)
    }
  }

  private async audit(report: string, actor: IndicatorActor, extra: Row): Promise<void> {
    await this.auditService.record({
      action: 'READ',
      resourceType: 'indicator_report',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { report, ...extra }
    })
  }

  /** Condición común: hospital, sedes autorizadas y ocultar las definiciones financieras donde no hay report:financial. */
  private async base(facilityIds: string[], actor: IndicatorActor, params: unknown[]): Promise<string> {
    const money = await this.scope.moneyFacilities(actor)
    params.push(actor.tenantId, facilityIds, money)
    const n = params.length
    return `s."tenant_id" = $${n - 2} AND s."facility_id" = ANY($${n - 1}::uuid[]) AND (NOT d."is_financial" OR s."facility_id" = ANY($${n}::uuid[]))`
  }

  async list(q: SnapshotQueryRequestDto, actor: IndicatorActor): Promise<Row> {
    const facilityIds = await this.scope.resolveFacilities(q.facilityId, actor)
    const params: unknown[] = []
    let where = await this.base(facilityIds, actor, params)
    if (q.definitionId) where += ` AND s."definition_id" = $${params.push(q.definitionId)}`
    if (q.status) where += ` AND s."status" = $${params.push(q.status)}`
    if (q.from) where += ` AND s."period_end" >= $${params.push(q.from)}::date`
    if (q.to) where += ` AND s."period_start" <= $${params.push(q.to)}::date`
    const page = q.page ?? 1
    const pageSize = q.pageSize ?? DEFAULT_PAGE_SIZE
    const [{ total }] = await this.dataSource.query(
      `SELECT count(*)::int AS total FROM "indicator_snapshots" s JOIN "indicator_definitions" d ON d."id" = s."definition_id" WHERE ${where}`,
      params
    )
    const rows: Row[] = await this.dataSource.query(
      `SELECT s.*, d."code", d."name", d."unit", d."is_financial" FROM "indicator_snapshots" s JOIN "indicator_definitions" d ON d."id" = s."definition_id"
        WHERE ${where} ORDER BY s."period_end" DESC, d."code", s."facility_id" LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      params
    )
    await this.audit('snapshots', actor, { facilityIds, definitionId: q.definitionId ?? null, rows: rows.length })
    return { data: rows.map(mapSnapshot), page, pageSize, total }
  }

  /** Serie histórica de un indicador en una sede, con tendencia (regresión lineal sobre los puntos con valor). */
  async series(definitionId: string, q: SeriesQueryRequestDto, actor: IndicatorActor): Promise<Row> {
    const [def]: Row[] = await this.dataSource.query('SELECT * FROM "indicator_definitions" WHERE "id" = $1 AND "tenant_id" = $2', [
      definitionId,
      actor.tenantId
    ])
    if (!def) throw new NotFoundException('Indicador no encontrado')
    const facilityId = (q.facilityId ?? actor.facilityId).toLowerCase()
    const [facilityIds] = [await this.scope.resolveFacilities(facilityId, actor)]
    if (def.is_financial && !(await this.scope.moneyFacilities(actor)).includes(facilityId)) {
      throw new ForbiddenException('Se requiere el permiso report:financial en la sede para ver este indicador')
    }
    const params: unknown[] = [actor.tenantId, definitionId, facilityId]
    let where = '"tenant_id" = $1 AND "definition_id" = $2 AND "facility_id" = $3'
    if (q.from) where += ` AND "period_end" >= $${params.push(q.from)}::date`
    if (q.to) where += ` AND "period_start" <= $${params.push(q.to)}::date`
    const rows: Row[] = await this.dataSource.query(
      `SELECT * FROM (SELECT * FROM "indicator_snapshots" WHERE ${where} ORDER BY "period_end" DESC LIMIT ${MAX_SERIES_POINTS}) x ORDER BY "period_end"`,
      params
    )
    const points = rows.map(mapSnapshot)
    const trend = computeTrend(
      points.map(p => (p.value as number | null) ?? null),
      def.good_direction as Direction
    )
    await this.audit('series', actor, { definitionId, facilityIds, points: points.length })
    return {
      definition: camelize(def),
      facilityId,
      points,
      trend,
      latestStatus: points.length ? points[points.length - 1].status : null
    }
  }

  /** Alertas: el último valor calculado de cada indicador y sede, cuando está en rojo. */
  async alerts(q: AlertQueryRequestDto, actor: IndicatorActor): Promise<Row> {
    const facilityIds = await this.scope.resolveFacilities(q.facilityId, actor)
    const params: unknown[] = []
    const where = await this.base(facilityIds, actor, params)
    const rows: Row[] = await this.dataSource.query(
      `SELECT * FROM (
         SELECT DISTINCT ON (s."definition_id", s."facility_id") s.*, d."code", d."name", d."unit", d."is_financial"
           FROM "indicator_snapshots" s JOIN "indicator_definitions" d ON d."id" = s."definition_id" AND d."active"
          WHERE ${where} ORDER BY s."definition_id", s."facility_id", s."period_end" DESC, s."calculated_at" DESC) latest
        WHERE latest."status" = 'red' ORDER BY latest."period_end" DESC, latest."code"`,
      params
    )
    await this.audit('alerts', actor, { facilityIds, alerts: rows.length })
    return { count: rows.length, alerts: rows.map(mapSnapshot) }
  }

  /** Exportación CSV auditada de los valores (los financieros solo donde hay report:financial). */
  async exportCsv(q: SnapshotQueryRequestDto, actor: IndicatorActor): Promise<{ csv: string; rows: number; filename: string }> {
    const facilityIds = await this.scope.resolveFacilities(q.facilityId, actor)
    const params: unknown[] = []
    let where = await this.base(facilityIds, actor, params)
    if (q.definitionId) where += ` AND s."definition_id" = $${params.push(q.definitionId)}`
    if (q.status) where += ` AND s."status" = $${params.push(q.status)}`
    if (q.from) where += ` AND s."period_end" >= $${params.push(q.from)}::date`
    if (q.to) where += ` AND s."period_start" <= $${params.push(q.to)}::date`
    const rows: Row[] = await this.dataSource.query(
      `SELECT s.*, d."code", d."name", d."unit" FROM "indicator_snapshots" s JOIN "indicator_definitions" d ON d."id" = s."definition_id"
        WHERE ${where} ORDER BY s."period_end" DESC, d."code" LIMIT ${MAX_EXPORT_ROWS}`,
      params
    )
    const head = ['codigo', 'nombre', 'sede', 'periodo_inicio', 'periodo_fin', 'valor', 'unidad', 'verde', 'amarillo', 'estado']
    const lines = rows.map(r =>
      [
        r.code,
        r.name,
        r.facility_id,
        isoDate(r.period_start),
        isoDate(r.period_end),
        r.value,
        r.unit,
        r.green_threshold,
        r.yellow_threshold,
        r.status
      ]
        .map(csvCell)
        .join(',')
    )
    const csv = [head.join(','), ...lines].join('\r\n') + '\r\n'
    await this.auditService.record({
      action: 'EXPORT',
      resourceType: 'indicator_report',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { report: 'snapshots', facilityIds, rows: rows.length }
    })
    return { csv, rows: rows.length, filename: 'indicadores.csv' }
  }
}
