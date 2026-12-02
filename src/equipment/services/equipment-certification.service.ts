import { BadRequestException, ConflictException, Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { DEFAULT_ALERT_DAYS } from '../constants/equipment.constants'
import { CreateCertificationRequestDto } from '../dto/request/equipment-request.dto'
import { EquipmentActor, EquipmentAlertItem } from '../interfaces/equipment.interface'
import { EquipmentCertification } from '../model/equipment-certification.entity'
import { EquipmentService } from './equipment.service'

type Row = Record<string, unknown>

/** Calibraciones y certificaciones: solo se agregan; un nuevo registro reemplaza al anterior como vigente. */
@Injectable()
export class EquipmentCertificationService {
  constructor(
    @InjectRepository(EquipmentCertification) private readonly repository: Repository<EquipmentCertification>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly equipmentService: EquipmentService
  ) {}

  async create(equipmentId: string, dto: CreateCertificationRequestDto, actor: EquipmentActor): Promise<EquipmentCertification> {
    await this.equipmentService.getOrFail(equipmentId, actor)
    if (dto.validUntil < dto.performedAt) throw new BadRequestException('El vencimiento no puede ser anterior a la fecha de realización')
    try {
      return await this.auditService.audited(
        manager =>
          manager.getRepository(EquipmentCertification).save(
            manager.getRepository(EquipmentCertification).create({
              tenantId: actor.tenantId,
              equipmentId,
              kind: dto.kind,
              certificateNumber: dto.certificateNumber.trim(),
              issuedBy: dto.issuedBy.trim(),
              performedAt: dto.performedAt,
              validUntil: dto.validUntil,
              notes: dto.notes?.trim() || null,
              createdBy: actor.userId
            })
          ),
        row => ({
          action: 'CREATE',
          resourceType: 'equipment_certification',
          resourceId: row.id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: actor.facilityId,
          afterSummary: { equipmentId, kind: row.kind, certificateNumber: row.certificateNumber, validUntil: row.validUntil }
        })
      )
    } catch (error) {
      if ((error as { driverError?: { code?: string } }).driverError?.code === '23505')
        throw new ConflictException('Ya existe un registro con ese número para este equipo y tipo')
      throw error
    }
  }

  async list(equipmentId: string, actor: EquipmentActor): Promise<EquipmentCertification[]> {
    await this.equipmentService.getOrFail(equipmentId, actor)
    return this.repository.find({ where: { tenantId: actor.tenantId, equipmentId }, order: { validUntil: 'DESC', createdAt: 'DESC' } })
  }

  /** Vencimientos de la sede: lo vigente más reciente por equipo y tipo que vence dentro de la ventana o ya venció, y garantías. */
  async alerts(days: number | undefined, actor: EquipmentActor): Promise<EquipmentAlertItem[]> {
    const window = days ?? DEFAULT_ALERT_DAYS
    const rows: Row[] = await this.dataSource.query(
      `SELECT 'cert' AS src, e."id", e."code", e."name", e."status", e."facility_id", c."kind", c."certificate_number", c."valid_until"::text AS due, (c."valid_until" - current_date) AS remaining
         FROM "medical_equipment" e
         JOIN LATERAL (SELECT DISTINCT ON (x."kind") x.* FROM "equipment_certifications" x WHERE x."equipment_id" = e."id" ORDER BY x."kind", x."valid_until" DESC, x."created_at" DESC) c ON true
        WHERE e."tenant_id" = $1 AND e."facility_id" = $2 AND e."status" <> 'decommissioned' AND c."valid_until" <= current_date + $3::int
       UNION ALL
       SELECT 'warranty', e."id", e."code", e."name", e."status", e."facility_id", NULL, NULL, e."warranty_until"::text, (e."warranty_until" - current_date)
         FROM "medical_equipment" e
        WHERE e."tenant_id" = $1 AND e."facility_id" = $2 AND e."status" <> 'decommissioned' AND e."warranty_until" IS NOT NULL
          AND e."warranty_until" BETWEEN current_date AND current_date + $3::int
       ORDER BY remaining, code`,
      [actor.tenantId, actor.facilityId, window]
    )
    return rows.map(r => {
      const remaining = Number(r.remaining)
      const cert = r.src === 'cert'
      return {
        type: cert ? (remaining < 0 ? 'certification_expired' : 'certification_expiring') : 'warranty_expiring',
        equipmentId: r.id as string,
        code: r.code as string,
        name: r.name as string,
        status: r.status as string,
        facilityId: r.facility_id as string,
        kind: (r.kind as string) ?? null,
        certificateNumber: (r.certificate_number as string) ?? null,
        dueDate: r.due as string,
        daysRemaining: remaining
      }
    })
  }
}
