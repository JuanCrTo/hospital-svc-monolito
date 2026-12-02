import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { CreateShiftPeriodRequestDto } from '../dto/request/shift-period-request.dto'
import { ShiftActor, ShiftPeriodView } from '../interfaces/shift.interface'
import { mapPeriod } from '../mapper/shift.mapper'
import { assertDate, daysBetween, rowsOf } from '../utils/shift.util'

const COLUMNS = `"id", "facility_id", "department_id", to_char("period_start", 'YYYY-MM-DD') AS period_start, to_char("period_end", 'YYYY-MM-DD') AS period_end,
  "status", "published_by", "published_at", "created_at"`

/** Periodos de programación por sede/departamento: borrador → publicado (final). Publicado = solo intercambios o cancelaciones. */
@Injectable()
export class ShiftPeriodService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async create(dto: CreateShiftPeriodRequestDto, actor: ShiftActor): Promise<ShiftPeriodView> {
    const facilityId = this.requireFacility(actor)
    assertDate(dto.periodStart, 'periodStart')
    assertDate(dto.periodEnd, 'periodEnd')
    const span = daysBetween(dto.periodStart, dto.periodEnd)
    if (span < 0) throw new BadRequestException('periodEnd must not precede periodStart')
    if (span > 61) throw new BadRequestException('A period cannot exceed 62 days')
    return this.auditService.audited(
      async manager => {
        if (dto.departmentId) {
          const dept = rowsOf(
            await manager.query('SELECT 1 FROM "departments" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3', [
              dto.departmentId,
              actor.tenantId,
              facilityId
            ])
          )
          if (!dept.length) throw new NotFoundException('Department not found in this facility')
        }
        const rows = rowsOf(
          await manager.query(
            `INSERT INTO "shift_periods" ("tenant_id","facility_id","department_id","period_start","period_end","created_by") VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${COLUMNS}`,
            [actor.tenantId, facilityId, dto.departmentId ?? null, dto.periodStart, dto.periodEnd, actor.userId]
          )
        )
        return mapPeriod(rows[0])
      },
      period => ({
        action: 'CREATE',
        resourceType: 'shift_period',
        resourceId: period.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId,
        afterSummary: { periodStart: period.periodStart, periodEnd: period.periodEnd, departmentId: period.departmentId, status: period.status }
      })
    )
  }

  async list(actor: ShiftActor, status?: string): Promise<ShiftPeriodView[]> {
    const rows = rowsOf(
      await this.dataSource.query(
        `SELECT ${COLUMNS} FROM "shift_periods" WHERE "tenant_id" = $1 AND "facility_id" = $2 AND ($3::text IS NULL OR "status" = $3) ORDER BY "period_start" DESC LIMIT 200`,
        [actor.tenantId, this.requireFacility(actor), status ?? null]
      )
    )
    return rows.map(mapPeriod)
  }

  /** Publica un periodo en borrador. La escritura está condicionada al estado leído: dos publicaciones simultáneas → una gana, la otra 409. */
  async publish(id: string, actor: ShiftActor): Promise<ShiftPeriodView> {
    const facilityId = this.requireFacility(actor)
    return this.auditService
      .audited(
        async manager => {
          const rows = rowsOf(
            await manager.query(
              `UPDATE "shift_periods" SET "status" = 'published', "published_by" = $4, "published_at" = now()
             WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3 AND "status" = 'draft' RETURNING ${COLUMNS}`,
              [id, actor.tenantId, facilityId, actor.userId]
            )
          )
          if (!rows.length) {
            const current = rowsOf(
              await manager.query('SELECT "status" FROM "shift_periods" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3', [
                id,
                actor.tenantId,
                facilityId
              ])
            )
            if (!current.length) throw new NotFoundException('Period not found')
            throw new ConflictException('Period is already published')
          }
          const counts = rowsOf<{ n: string }>(
            await manager.query(
              `SELECT count(*)::text AS n FROM "shift_assignments" WHERE "tenant_id" = $1 AND "facility_id" = $2 AND "shift_date" BETWEEN $3 AND $4
               AND ($5::uuid IS NULL OR "department_id" IS NOT DISTINCT FROM $5) AND "status" <> 'cancelled'`,
              [actor.tenantId, facilityId, rows[0].period_start, rows[0].period_end, rows[0].department_id]
            )
          )
          return { period: mapPeriod(rows[0]), shifts: Number(counts[0].n) }
        },
        ({ period, shifts }) => ({
          action: 'STATE_CHANGE',
          resourceType: 'shift_period',
          resourceId: period.id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId,
          beforeSummary: { status: 'draft' },
          afterSummary: {
            status: 'published',
            periodStart: period.periodStart,
            periodEnd: period.periodEnd,
            departmentId: period.departmentId,
            shifts
          }
        })
      )
      .then(result => result.period)
  }

  async removeDraft(id: string, actor: ShiftActor): Promise<void> {
    const facilityId = this.requireFacility(actor)
    await this.auditService.audited(
      async manager => {
        const rows = rowsOf(
          await manager.query(
            `DELETE FROM "shift_periods" WHERE "id" = $1 AND "tenant_id" = $2 AND "facility_id" = $3 AND "status" = 'draft' RETURNING "id"`,
            [id, actor.tenantId, facilityId]
          )
        )
        if (!rows.length) throw new ConflictException('Only an existing draft period can be deleted')
      },
      () => ({ action: 'DELETE', resourceType: 'shift_period', resourceId: id, actorUserId: actor.userId, tenantId: actor.tenantId, facilityId })
    )
  }

  private requireFacility(actor: ShiftActor): string {
    if (!actor.facilityId) throw new ForbiddenException('Facility context required')
    return actor.facilityId
  }
}
