import { BadRequestException, Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { LabMetricsResponseDto } from '../dto/response/lab-response.dto'
import { LabActor } from '../interfaces/lab.interface'
import { requireFacility } from './lab-context.util'

const round = (value: number) => Math.round(value * 100) / 100

/** Indicadores del laboratorio por sede y periodo (fecha de creación de la muestra). */
@Injectable()
export class LabMetricsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async metrics(from: string, to: string, actor: LabActor): Promise<LabMetricsResponseDto> {
    const facilityId = requireFacility(actor)
    const fromDate = new Date(from)
    const toDate = new Date(to)
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime()) || fromDate > toDate) {
      throw new BadRequestException('Invalid date range')
    }
    // Rango [from, to + 1 día) sobre fechas ISO
    const params = [actor.tenantId, facilityId, from.slice(0, 10), to.slice(0, 10)]
    const scope = `s."tenant_id" = $1 AND s."facility_id" = $2 AND s."created_at" >= $3::date AND s."created_at" < ($4::date + 1)`

    const byStatus: Array<{ status: string; count: string }> = await this.dataSource.query(
      `SELECT s."status", COUNT(*) AS count FROM "lab_specimens" s WHERE ${scope} GROUP BY s."status" ORDER BY s."status"`,
      params
    )
    const reasons: Array<{ reason: string; count: string }> = await this.dataSource.query(
      `SELECT s."rejection_reason" AS reason, COUNT(*) AS count FROM "lab_specimens" s
       WHERE ${scope} AND s."status" = 'rechazada' GROUP BY s."rejection_reason" ORDER BY count DESC`,
      params
    )
    const tat: Array<{ section: string; processed: string; avg_hours: string | null; within: string }> = await this.dataSource.query(
      `SELECT t."section",
              COUNT(*) AS processed,
              AVG(EXTRACT(EPOCH FROM (s."processed_at" - s."received_at")) / 3600) AS avg_hours,
              COUNT(*) FILTER (WHERE s."processed_at" - s."received_at" <= make_interval(hours => t."tat_hours")) AS within
       FROM "lab_specimens" s JOIN "lab_tests" t ON t."id" = s."test_id"
       WHERE ${scope} AND s."status" = 'procesada' AND s."received_at" IS NOT NULL AND s."processed_at" IS NOT NULL
       GROUP BY t."section" ORDER BY t."section"`,
      params
    )
    const critical: Array<{ count: string }> = await this.dataSource.query(
      `SELECT COUNT(*) AS count FROM "lab_specimen_results" r JOIN "lab_specimens" s ON s."id" = r."specimen_id"
       WHERE ${scope} AND r."stage" = 'preliminary' AND r."is_critical" = true`,
      params
    )

    const total = byStatus.reduce((sum, row) => sum + Number(row.count), 0)
    const rejected = Number(byStatus.find(row => row.status === 'rechazada')?.count ?? 0)
    const result: LabMetricsResponseDto = {
      from,
      to,
      totalSpecimens: total,
      byStatus: byStatus.map(row => ({ status: row.status, count: Number(row.count) })),
      rejectionRatePct: total ? round((rejected / total) * 100) : 0,
      rejectionReasons: reasons.map(row => ({ reason: row.reason, count: Number(row.count) })),
      tatBySection: tat.map(row => ({
        section: row.section,
        processed: Number(row.processed),
        avgTatHours: row.avg_hours === null ? null : round(Number(row.avg_hours)),
        withinTargetPct: Number(row.processed) ? round((Number(row.within) / Number(row.processed)) * 100) : null
      })),
      criticalResults: Number(critical[0]?.count ?? 0)
    }

    await this.auditService.record({
      action: 'READ',
      resourceType: 'lab_metrics',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId,
      afterSummary: { from, to, totalSpecimens: total }
    })
    return result
  }
}
