import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource, EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { CreateShiftTemplateRequestDto, UpdateShiftTemplateRequestDto } from '../dto/request/shift-template-request.dto'
import { ShiftActor, ShiftTemplateView } from '../interfaces/shift.interface'
import { mapTemplate } from '../mapper/shift.mapper'
import { rowsOf } from '../utils/shift.util'

const COLUMNS = `"id", "facility_id", "department_id", "code", "name", "shift_type", "start_time"::text AS start_time, "end_time"::text AS end_time,
  "crosses_midnight", "min_staff", "color", "status", "created_at", "updated_at"`

/** Catálogo de plantillas de turno por sede (o de todo el hospital). Toda mutación se audita en la misma transacción. */
@Injectable()
export class ShiftTemplateService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async create(dto: CreateShiftTemplateRequestDto, actor: ShiftActor): Promise<ShiftTemplateView> {
    if (dto.startTime === dto.endTime) throw new BadRequestException('startTime and endTime must differ')
    const facilityId = dto.allFacilities ? null : (dto.facilityId ?? actor.facilityId)
    if (!dto.allFacilities && !facilityId) throw new BadRequestException('A facility is required (select one or use allFacilities)')
    return this.auditService.audited(
      async manager => {
        if (facilityId) await this.assertFacility(manager, actor.tenantId, facilityId)
        if (dto.departmentId) await this.assertDepartment(manager, actor.tenantId, dto.departmentId, facilityId)
        const rows = rowsOf(
          await manager.query(
            `INSERT INTO "shift_templates" ("tenant_id","facility_id","department_id","code","name","shift_type","start_time","end_time","crosses_midnight","min_staff","color","created_by")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${COLUMNS}`,
            [
              actor.tenantId,
              facilityId,
              dto.departmentId ?? null,
              dto.code.toUpperCase(),
              dto.name.trim(),
              dto.shiftType,
              dto.startTime,
              dto.endTime,
              dto.endTime < dto.startTime,
              dto.minStaff ?? 1,
              dto.color ?? null,
              actor.userId
            ]
          )
        )
        return mapTemplate(rows[0])
      },
      template => ({
        action: 'CREATE',
        resourceType: 'shift_template',
        resourceId: template.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { code: template.code, startTime: template.startTime, endTime: template.endTime, minStaff: template.minStaff }
      })
    )
  }

  async list(actor: ShiftActor, status?: string): Promise<ShiftTemplateView[]> {
    const rows = rowsOf(
      await this.dataSource.query(
        `SELECT ${COLUMNS} FROM "shift_templates"
         WHERE "tenant_id" = $1 AND ("facility_id" IS NULL OR "facility_id" = $2) AND ($3::text IS NULL OR "status" = $3)
         ORDER BY "start_time", "code"`,
        [actor.tenantId, actor.facilityId, status ?? null]
      )
    )
    return rows.map(mapTemplate)
  }

  async findById(id: string, actor: ShiftActor): Promise<ShiftTemplateView> {
    const rows = rowsOf(
      await this.dataSource.query(
        `SELECT ${COLUMNS} FROM "shift_templates" WHERE "id" = $1 AND "tenant_id" = $2 AND ("facility_id" IS NULL OR "facility_id" = $3)`,
        [id, actor.tenantId, actor.facilityId]
      )
    )
    if (!rows[0]) throw new NotFoundException('Shift template not found')
    return mapTemplate(rows[0])
  }

  async update(id: string, dto: UpdateShiftTemplateRequestDto, actor: ShiftActor): Promise<ShiftTemplateView> {
    return this.auditService
      .audited(
        async manager => {
          const current = rowsOf(
            await manager.query(
              `SELECT ${COLUMNS} FROM "shift_templates" WHERE "id" = $1 AND "tenant_id" = $2 AND ("facility_id" IS NULL OR "facility_id" = $3) FOR UPDATE`,
              [id, actor.tenantId, actor.facilityId]
            )
          )[0]
          if (!current) throw new NotFoundException('Shift template not found')
          const before = mapTemplate(current)
          const start = dto.startTime ?? before.startTime
          const end = dto.endTime ?? before.endTime
          if (start === end) throw new BadRequestException('startTime and endTime must differ')
          const rows = rowsOf(
            await manager.query(
              `UPDATE "shift_templates" SET "name" = $2, "shift_type" = $3, "start_time" = $4, "end_time" = $5, "crosses_midnight" = $6,
                      "min_staff" = $7, "color" = $8, "status" = $9, "updated_at" = now()
               WHERE "id" = $1 AND "tenant_id" = $10 RETURNING ${COLUMNS}`,
              [
                id,
                dto.name?.trim() ?? before.name,
                dto.shiftType ?? before.shiftType,
                start,
                end,
                end < start,
                dto.minStaff ?? before.minStaff,
                dto.color ?? before.color,
                dto.status ?? before.status,
                actor.tenantId
              ]
            )
          )
          return { before, after: mapTemplate(rows[0]) }
        },
        ({ before, after }) => ({
          action: 'UPDATE',
          resourceType: 'shift_template',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          beforeSummary: {
            name: before.name,
            startTime: before.startTime,
            endTime: before.endTime,
            minStaff: before.minStaff,
            status: before.status
          },
          afterSummary: { name: after.name, startTime: after.startTime, endTime: after.endTime, minStaff: after.minStaff, status: after.status }
        })
      )
      .then(result => result.after)
  }

  private async assertFacility(manager: EntityManager, tenantId: string, facilityId: string): Promise<void> {
    const rows = rowsOf(await manager.query('SELECT 1 FROM "facilities" WHERE "id" = $1 AND "tenant_id" = $2', [facilityId, tenantId]))
    if (!rows.length) throw new NotFoundException('Facility not found')
  }

  private async assertDepartment(manager: EntityManager, tenantId: string, departmentId: string, facilityId: string | null): Promise<void> {
    const rows = rowsOf(await manager.query('SELECT "facility_id" FROM "departments" WHERE "id" = $1 AND "tenant_id" = $2', [departmentId, tenantId]))
    if (!rows.length) throw new NotFoundException('Department not found')
    if (facilityId && rows[0].facility_id !== facilityId) throw new ConflictException('Department does not belong to the facility')
    if (!facilityId) throw new ForbiddenException('A department requires a facility-specific template')
  }
}
