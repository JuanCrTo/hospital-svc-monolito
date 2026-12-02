import { BadRequestException, Injectable } from '@nestjs/common'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { ReportKind } from '../constants/report.constants'
import { CompareQueryRequestDto, ExportQueryRequestDto, LogisticsQueryRequestDto, ReportQueryRequestDto } from '../dto/request/report-request.dto'
import { Json, ReportActor, ReportScope } from '../interfaces/report.interface'
import { num, toCsv } from '../utils/csv.util'
import { ReportCareService } from './report-care.service'
import { ReportFinancialService } from './report-financial.service'
import { ReportHrService } from './report-hr.service'
import { ReportLogisticsService } from './report-logistics.service'
import { ReportScopeService } from './report-scope.service'

const DAY_MS = 86_400_000
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)

/** Orquesta los reportes gerenciales: valida el alcance, calcula, audita la lectura y exporta. Solo lectura. */
@Injectable()
export class ReportService {
  constructor(
    private readonly scopeService: ReportScopeService,
    private readonly care: ReportCareService,
    private readonly financial: ReportFinancialService,
    private readonly logistics: ReportLogisticsService,
    private readonly hr: ReportHrService,
    private readonly audit: AuditService
  ) {}

  private header(s: ReportScope): Json {
    return { from: s.from, to: s.to, facilityIds: s.facilityIds, includesMoney: s.includeMoney }
  }

  private async log(action: 'READ' | 'EXPORT', report: string, s: ReportScope, actor: ReportActor, extra: Json = {}): Promise<void> {
    await this.audit.record({
      action,
      resourceType: 'management_report',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { report, from: s.from, to: s.to, facilityIds: s.facilityIds, includesMoney: s.includeMoney, ...extra }
    })
  }

  async careReport(q: ReportQueryRequestDto, actor: ReportActor): Promise<Json> {
    const s = await this.scopeService.resolve(q, actor)
    const data = { ...this.header(s), ...(await this.care.build(s)) }
    await this.log('READ', 'care', s, actor)
    return data
  }

  async financialReport(q: ReportQueryRequestDto, actor: ReportActor): Promise<Json> {
    const s = await this.scopeService.resolve(q, actor, true)
    const data = { ...this.header(s), ...(await this.financial.build(s)) }
    await this.log('READ', 'financial', s, actor)
    return data
  }

  async logisticsReport(q: LogisticsQueryRequestDto, actor: ReportActor): Promise<Json> {
    const s = await this.scopeService.resolve(q, actor)
    const data = { ...this.header(s), ...(await this.logistics.build(s, q.expiringDays)) }
    await this.log('READ', 'logistics', s, actor)
    return data
  }

  async hrReport(q: ReportQueryRequestDto, actor: ReportActor): Promise<Json> {
    const s = await this.scopeService.resolve(q, actor)
    const data = { ...this.header(s), ...(await this.hr.build(s)) }
    await this.log('READ', 'hr', s, actor)
    return data
  }

  /** Indicadores clave planos de un periodo (los de dinero solo si el alcance los incluye). */
  private async kpis(s: ReportScope): Promise<Record<string, number | null>> {
    const [ap, rooms, beds, lab, inv, cov, hours, labor] = await Promise.all([
      this.care.appointments(s),
      this.care.rooms(s),
      this.care.beds(s),
      this.care.lab(s),
      this.logistics.inventory(s),
      this.hr.coverage(s),
      this.hr.hours(s),
      s.includeMoney ? this.hr.laborCost(s) : Promise.resolve({} as Json)
    ])
    const k: Record<string, number | null> = {
      appointments: ap.total as number,
      noShowRatePct: ap.noShowRatePct as number | null,
      roomOccupancyPct: rooms.occupancyPct as number | null,
      bedOccupancyPct: beds.occupancyPct as number | null,
      labAvgTatHours: lab.avgTatHours as number | null,
      inventoryRotation: inv.rotation as number | null,
      shiftCoveragePct: cov.coveragePct as number | null,
      scheduledHours: hours.totalHours as number
    }
    if (s.includeMoney) {
      const [billing, collections, aging, glosas] = await Promise.all([
        this.financial.billing(s),
        this.financial.collections(s),
        this.financial.aging(s),
        this.financial.glosas(s)
      ])
      k.invoicedTotal = billing.total as number
      k.collectedTotal = collections.total as number
      k.receivablesTotal = aging.total as number
      k.glosasAmount = glosas.amount as number
      k.inventoryValuation = inv.valuation as number
      k.laborCost = (labor.totalCost as number) ?? 0
    }
    return k
  }

  async dashboard(q: ReportQueryRequestDto, actor: ReportActor): Promise<Json> {
    const s = await this.scopeService.resolve(q, actor)
    const [kpis, expiring] = await Promise.all([this.kpis(s), this.logistics.expiring(s, 90)])
    const data = { ...this.header(s), kpis, expiringLots90d: expiring.lots, alreadyExpiredLots: expiring.alreadyExpired }
    await this.log('READ', 'dashboard', s, actor)
    return data
  }

  async compare(q: CompareQueryRequestDto, actor: ReportActor): Promise<Json> {
    if (!!q.compareFrom !== !!q.compareTo) throw new BadRequestException('Indique compareFrom y compareTo juntos, o ninguno')
    const s = await this.scopeService.resolve(q, actor)
    let cf = q.compareFrom
    let ct = q.compareTo
    if (!cf || !ct) {
      const start = this.scopeService.parseDate(s.from, 'La fecha inicial')
      const days = Math.round((this.scopeService.parseDate(s.to, 'La fecha final') - start) / DAY_MS) + 1
      cf = iso(start - days * DAY_MS)
      ct = iso(start - DAY_MS)
    }
    this.scopeService.assertRange(cf, ct, 'El periodo de comparación')
    const prev: ReportScope = { ...s, from: cf, to: ct }
    const [current, previous] = await Promise.all([this.kpis(s), this.kpis(prev)])
    const rows = Object.keys(current).map(key => {
      const a = current[key]
      const b = previous[key]
      return {
        indicator: key,
        current: a,
        previous: b,
        delta: a !== null && b !== null ? num(a - b, 4) : null,
        deltaPct: a !== null && b !== null && b !== 0 ? num(((a - b) / Math.abs(b)) * 100) : null
      }
    })
    await this.log('READ', 'compare', s, actor, { compareFrom: cf, compareTo: ct })
    return { ...this.header(s), current: { from: s.from, to: s.to }, previous: { from: cf, to: ct }, indicators: rows }
  }

  /** Exportación CSV auditada (acción EXPORT); el reporte financiero exige `report:financial` igual que su lectura. */
  async exportCsv(q: ExportQueryRequestDto, actor: ReportActor): Promise<{ csv: string; rows: number; filename: string }> {
    const kind: ReportKind = q.report
    const s = await this.scopeService.resolve(q, actor, kind === 'financial')
    const data =
      kind === 'care'
        ? await this.care.build(s)
        : kind === 'financial'
          ? await this.financial.build(s)
          : kind === 'logistics'
            ? await this.logistics.build(s, q.expiringDays)
            : await this.hr.build(s)
    const csv = toCsv({ ...this.header(s), ...data })
    const rows = csv.split('\r\n').length - 2
    await this.log('EXPORT', kind, s, actor, { rows })
    return { csv, rows, filename: `reporte-${kind}-${s.from}-${s.to}.csv` }
  }
}
