import { BadRequestException, Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { GLOSA_CONCEPTS, GlosaConceptCode } from '../constants/claims-audit.constants'
import { ClaimsMetricsResponseDto } from '../dto/response/claims-metrics-response.dto'
import { ClaimsActor, ClaimsMetricsFilters } from '../interfaces/claims-audit.interface'
import { fromCents, toCents } from '../utils/money.util'

// Radicaciones efectivamente presentadas al pagador en el periodo
const FILINGS_CTE = `
  WITH f AS (
    SELECT "id", "total_amount" FROM "claim_filings"
    WHERE "tenant_id" = $1
      AND "status" NOT IN ('preparada', 'devuelta')
      AND ($2::date IS NULL OR "filing_date" >= $2::date)
      AND ($3::date IS NULL OR "filing_date" <= $3::date)
      AND ($4::uuid IS NULL OR "payer_id" = $4::uuid)
  )
`

const SUMMARY_SQL = `${FILINGS_CTE}
  SELECT
    (SELECT COUNT(*) FROM f) AS "filings",
    (SELECT COALESCE(SUM("total_amount"), 0) FROM f) AS "filed",
    COUNT(g."id") AS "glosas",
    COALESCE(SUM(g."amount"), 0) AS "glosed",
    COALESCE(SUM(COALESCE(g."conciliation_accepted_amount", g."accepted_amount")) FILTER (WHERE g."status" <> 'levantada'), 0) AS "accepted",
    COALESCE(SUM(g."conciliation_recognized_amount"), 0) AS "recovered",
    AVG(EXTRACT(EPOCH FROM (g."responded_at" - g."notified_at"::timestamptz)) / 86400) FILTER (WHERE g."responded_at" IS NOT NULL) AS "avg_days",
    COUNT(*) FILTER (WHERE g."status" = 'abierta' AND g."response_deadline" < CURRENT_DATE) AS "overdue"
  FROM "claim_glosas" g
  WHERE g."tenant_id" = $1 AND g."filing_id" IN (SELECT "id" FROM f)
`

const BY_CONCEPT_SQL = `${FILINGS_CTE}
  SELECT g."concept_code" AS "concept", COUNT(*) AS "count", COALESCE(SUM(g."amount"), 0) AS "amount"
  FROM "claim_glosas" g
  WHERE g."tenant_id" = $1 AND g."filing_id" IN (SELECT "id" FROM f)
  GROUP BY g."concept_code"
  ORDER BY g."concept_code"
`

interface SummaryRow {
  filings: string
  filed: string
  glosas: string
  glosed: string
  accepted: string
  recovered: string
  avg_days: string | null
  overdue: string
}

@Injectable()
export class ClaimsMetricsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async metrics(filters: ClaimsMetricsFilters, actor: ClaimsActor): Promise<ClaimsMetricsResponseDto> {
    if (filters.from && filters.to && filters.from > filters.to) throw new BadRequestException('from must be before to')
    const params = [actor.tenantId, filters.from ?? null, filters.to ?? null, filters.payerId ?? null]
    const [summary]: SummaryRow[] = await this.dataSource.query(SUMMARY_SQL, params)
    const byConcept: Array<{ concept: number; count: string; amount: string }> = await this.dataSource.query(BY_CONCEPT_SQL, params)

    const filedCents = toCents(summary.filed)
    const glosedCents = toCents(summary.glosed)
    const result: ClaimsMetricsResponseDto = {
      from: filters.from ?? null,
      to: filters.to ?? null,
      payerId: filters.payerId ?? null,
      filingsCount: Number(summary.filings),
      filedAmount: fromCents(filedCents),
      glosedAmount: fromCents(glosedCents),
      glosedPercentage: filedCents > 0 ? Math.round((glosedCents / filedCents) * 10000) / 100 : 0,
      acceptedAmount: fromCents(toCents(summary.accepted)),
      recoveredInConciliation: fromCents(toCents(summary.recovered)),
      glosasCount: Number(summary.glosas),
      glosasByConcept: byConcept.map(row => ({
        conceptCode: Number(row.concept),
        conceptName: GLOSA_CONCEPTS[Number(row.concept) as GlosaConceptCode] ?? 'Desconocido',
        count: Number(row.count),
        amount: fromCents(toCents(row.amount))
      })),
      averageResponseDays: summary.avg_days === null ? null : Math.round(Number(summary.avg_days) * 10) / 10,
      overdueUnansweredGlosas: Number(summary.overdue)
    }

    await this.auditService.record({
      action: 'READ',
      resourceType: 'claims_metrics',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: actor.facilityId,
      afterSummary: { filters: { ...filters } }
    })
    return result
  }
}
