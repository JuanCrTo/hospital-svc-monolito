import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, In, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { NotificationService } from 'src/notification/notification.service'
import { mapLabResultToDto } from 'src/order/mapper/order-response.mapper'
import { ClinicalOrder } from 'src/order/model/clinical-order.entity'
import { LabResult } from 'src/order/model/lab-result.entity'
import { OrderService } from 'src/order/order.service'
import { PatientEntity } from 'src/patient/model/patient.entity'
import { LAB_CAPTURE_STATUSES, LAB_PRIORITY_WEIGHT, LAB_VALIDATION_REASON, LAB_WORKLIST_STATUSES, LabSection } from '../constants/lab.constants'
import { CaptureLabResultsRequestDto, ValidateLabResultRequestDto } from '../dto/request/lab-result-request.dto'
import { LabSpecimenResultResponseDto, LabWorklistItemResponseDto } from '../dto/response/lab-response.dto'
import { LabActor } from '../interfaces/lab.interface'
import { mapLabSpecimenToDto } from '../mapper/lab-response.mapper'
import { LabAnalyte } from '../model/lab-analyte.entity'
import { LabSpecimen } from '../model/lab-specimen.entity'
import { LabSpecimenResult } from '../model/lab-specimen-result.entity'
import { requireFacility } from './lab-context.util'
import { ageInYears, formatRange, interpretValue, selectRange } from './lab-interpretation.util'
import { LabSpecimenService } from './lab-specimen.service'

/** Captura (técnico), validación (bacteriólogo) y lista de trabajo. */
@Injectable()
export class LabResultService {
  private readonly logger = new Logger(LabResultService.name)

  constructor(
    @InjectRepository(LabSpecimen)
    private readonly specimenRepository: Repository<LabSpecimen>,
    @InjectRepository(LabSpecimenResult)
    private readonly linkRepository: Repository<LabSpecimenResult>,
    @InjectRepository(LabAnalyte)
    private readonly analyteRepository: Repository<LabAnalyte>,
    @InjectRepository(LabResult)
    private readonly labResultRepository: Repository<LabResult>,
    @InjectRepository(PatientEntity)
    private readonly patientRepository: Repository<PatientEntity>,
    private readonly specimenService: LabSpecimenService,
    private readonly orderService: OrderService,
    private readonly notificationService: NotificationService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  /** Registra resultados preliminares por analito con interpretación automática. */
  async capture(specimenId: string, dto: CaptureLabResultsRequestDto, actor: LabActor): Promise<LabSpecimenResultResponseDto[]> {
    const facilityId = requireFacility(actor)
    const specimen = await this.specimenService.getOrFail(specimenId, actor)
    const order = await this.specimenService.getLabOrderOrFail(specimen.orderId, actor)
    if (!LAB_CAPTURE_STATUSES.includes(specimen.status)) {
      throw new ConflictException(`Results cannot be captured for a specimen in status ${specimen.status}`)
    }

    const ids = dto.items.map(item => item.analyteId)
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Duplicate analytes in request')
    const analytes = await this.analyteRepository.find({
      where: { id: In(ids), testId: specimen.testId, tenantId: actor.tenantId },
      relations: { ranges: true }
    })
    if (analytes.length !== ids.length) throw new BadRequestException('Some analytes do not belong to the specimen test')
    if (analytes.some(a => !a.isActive)) throw new BadRequestException('Some analytes are inactive')
    const existing = await this.linkRepository.find({ where: { specimenId, analyteId: In(ids), stage: 'preliminary' } })
    if (existing.length) throw new ConflictException('Some analytes already have a preliminary result for this specimen')

    await this.specimenService.markInProcess(specimen, actor)
    const patient = await this.patientRepository.findOne({ where: { id: order.patientId, tenantId: actor.tenantId } })
    const age = ageInYears(patient?.birthDate, specimen.collectedAt ?? new Date())
    const byId = new Map(analytes.map(a => [a.id, a]))

    const output: LabSpecimenResultResponseDto[] = []
    const criticals: string[] = []
    // Todos los analitos, sus vínculos y la auditoría se guardan juntos (o ninguno).
    await this.dataSource.transaction(async manager => {
      for (const item of dto.items) {
        const analyte = byId.get(item.analyteId) as LabAnalyte
        const range = selectRange(analyte.ranges ?? [], dto.sex ?? null, age)
        const interpretation = interpretValue(item.value, range)
        // Reutiliza OrderService (valida orden y crea el lab_result preliminar)
        const result = await this.orderService.addLabResult(
          order.id,
          {
            analyteCode: analyte.code,
            analyteName: analyte.name,
            value: item.value,
            unit: analyte.unit ?? undefined,
            referenceRange: formatRange(range),
            interpretation,
            status: 'preliminary'
          },
          actor.tenantId,
          facilityId,
          actor.userId,
          manager
        )
        const link = await manager.withRepository(this.linkRepository).save(
          this.linkRepository.create({
            tenantId: actor.tenantId,
            specimenId,
            labResultId: result.id,
            analyteId: analyte.id,
            stage: 'preliminary',
            isCritical: interpretation === 'critical',
            createdBy: actor.userId
          })
        )
        if (link.isCritical) criticals.push(`${analyte.name}: ${item.value}${analyte.unit ? ` ${analyte.unit}` : ''}`)
        output.push({ specimenId, analyteId: analyte.id, stage: link.stage, isCritical: link.isCritical, result, validated: false })
      }

      await this.auditService.record(
        {
          action: 'CREATE',
          resourceType: 'lab_specimen_result',
          resourceId: specimenId,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId,
          afterSummary: { orderId: order.id, stage: 'preliminary', count: output.length, critical: criticals.length }
        },
        manager
      )
    })
    if (criticals.length) await this.alertCritical(order, specimen, criticals, actor)
    return output
  }

  async listBySpecimen(specimenId: string, actor: LabActor): Promise<LabSpecimenResultResponseDto[]> {
    const specimen = await this.specimenService.getOrFail(specimenId, actor)
    const links = await this.linkRepository.find({
      where: { specimenId: specimen.id, tenantId: actor.tenantId },
      relations: { labResult: true },
      order: { createdAt: 'ASC' }
    })
    const amended = new Set(links.filter(l => l.stage === 'final').map(l => l.labResult.amendsResultId))
    await this.auditService.record({
      action: 'READ',
      resourceType: 'lab_specimen_result',
      resourceId: specimenId,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: specimen.facilityId,
      afterSummary: { count: links.length }
    })
    return links.map(link => ({
      specimenId,
      analyteId: link.analyteId,
      stage: link.stage,
      isCritical: link.isCritical,
      result: mapLabResultToDto(link.labResult),
      validated: link.stage === 'final' || amended.has(link.labResultId)
    }))
  }

  /** Preliminares de la sede pendientes de validación. */
  async pendingValidation(actor: LabActor): Promise<LabSpecimenResultResponseDto[]> {
    const facilityId = requireFacility(actor)
    const links = await this.linkRepository
      .createQueryBuilder('link')
      .innerJoinAndSelect('link.labResult', 'result')
      .innerJoin('link.specimen', 'specimen')
      .where('link.tenant_id = :tenantId', { tenantId: actor.tenantId })
      .andWhere('specimen.facility_id = :facilityId', { facilityId })
      .andWhere("link.stage = 'preliminary'")
      .andWhere('NOT EXISTS (SELECT 1 FROM "lab_results" f WHERE f."amends_result_id" = result.id)')
      .orderBy('link.isCritical', 'DESC')
      .addOrderBy('link.createdAt', 'ASC')
      .take(500)
      .getMany()
    await this.auditService.record({
      action: 'READ',
      resourceType: 'lab_specimen_result',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId,
      afterSummary: { pendingValidation: links.length }
    })
    return links.map(link => ({
      specimenId: link.specimenId,
      analyteId: link.analyteId,
      stage: link.stage,
      isCritical: link.isCritical,
      result: mapLabResultToDto(link.labResult),
      validated: false
    }))
  }

  /** Emite la versión final como enmienda del preliminar (separación de funciones). */
  async validate(labResultId: string, dto: ValidateLabResultRequestDto, actor: LabActor): Promise<LabSpecimenResultResponseDto> {
    const facilityId = requireFacility(actor)
    const link = await this.linkRepository.findOne({
      where: { labResultId, tenantId: actor.tenantId, stage: 'preliminary' },
      relations: { labResult: true }
    })
    if (!link) throw new NotFoundException('Preliminary lab result not found')
    const specimen = await this.specimenService.getOrFail(link.specimenId, actor)
    await this.specimenService.getLabOrderOrFail(specimen.orderId, actor)
    const preliminary = link.labResult
    if (preliminary.status !== 'preliminary') throw new ConflictException('Only preliminary results can be validated')
    if (preliminary.reportedBy === actor.userId) throw new ConflictException('The user who captured the result cannot validate it')
    if (await this.labResultRepository.exist({ where: { amendsResultId: preliminary.id } })) {
      throw new ConflictException('Result has already been validated or amended')
    }

    // Inserción directa: OrderService.addLabResult fuerza 'corrected' al enmendar
    const saved = await this.auditService.audited(
      async manager => {
        const results = manager.getRepository(LabResult)
        const final = await results.save(
          results.create({
            tenantId: preliminary.tenantId,
            facilityId: preliminary.facilityId,
            orderId: preliminary.orderId,
            analyteCode: preliminary.analyteCode,
            analyteName: preliminary.analyteName,
            value: preliminary.value,
            unit: preliminary.unit,
            referenceRange: preliminary.referenceRange,
            interpretation: preliminary.interpretation,
            status: 'final',
            reportedBy: actor.userId,
            reportedAt: new Date(),
            amendsResultId: preliminary.id,
            amendmentReason: dto.comment ? `${LAB_VALIDATION_REASON}: ${dto.comment}`.slice(0, 500) : LAB_VALIDATION_REASON
          })
        )
        const links = manager.getRepository(LabSpecimenResult)
        await links.save(
          links.create({
            tenantId: actor.tenantId,
            specimenId: link.specimenId,
            labResultId: final.id,
            analyteId: link.analyteId,
            stage: 'final',
            isCritical: link.isCritical,
            createdBy: actor.userId
          })
        )
        return final
      },
      saved => ({
        action: 'CREATE',
        resourceType: 'lab_result',
        resourceId: saved.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId,
        afterSummary: { orderId: saved.orderId, status: 'final', amendsResultId: preliminary.id, validatedFrom: preliminary.reportedBy }
      })
    )
    await this.closeSpecimenIfComplete(specimen, actor)
    return {
      specimenId: link.specimenId,
      analyteId: link.analyteId,
      stage: 'final',
      isCritical: link.isCritical,
      result: mapLabResultToDto(saved),
      validated: true
    }
  }

  /** Lista de trabajo: recibidas/en proceso, por prioridad (stat > urgent > routine) y antigüedad. */
  async worklist(section: LabSection | undefined, actor: LabActor): Promise<LabWorklistItemResponseDto[]> {
    const facilityId = requireFacility(actor)
    const query = this.specimenRepository
      .createQueryBuilder('specimen')
      .innerJoinAndSelect('specimen.test', 'test')
      .innerJoinAndSelect('specimen.order', 'clinicalOrder')
      .where('specimen.tenant_id = :tenantId', { tenantId: actor.tenantId })
      .andWhere('specimen.facility_id = :facilityId', { facilityId })
      .andWhere('specimen.status IN (:...statuses)', { statuses: LAB_WORKLIST_STATUSES })
      .andWhere("clinicalOrder.status <> 'cancelled'")
    if (section) query.andWhere('test.section = :section', { section })
    const items = await query.orderBy('specimen.receivedAt', 'ASC').take(1000).getMany()

    const now = Date.now()
    const rows = items.map(specimen => {
      const start = (specimen.receivedAt ?? specimen.createdAt).getTime()
      const elapsedHours = Math.round(((now - start) / 3_600_000) * 100) / 100
      return {
        ...mapLabSpecimenToDto(specimen),
        patientId: specimen.order.patientId,
        orderPriority: specimen.order.priority,
        orderedBy: specimen.order.orderedBy,
        tatHours: specimen.test.tatHours,
        elapsedHours,
        overdue: elapsedHours > specimen.test.tatHours
      }
    })
    rows.sort((a, b) => (LAB_PRIORITY_WEIGHT[a.orderPriority] ?? 9) - (LAB_PRIORITY_WEIGHT[b.orderPriority] ?? 9) || b.elapsedHours - a.elapsedHours)

    await this.auditService.record({
      action: 'READ',
      resourceType: 'lab_worklist',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId,
      afterSummary: { section: section ?? null, count: rows.length, overdue: rows.filter(r => r.overdue).length }
    })
    return rows
  }

  /** Marca la muestra procesada cuando todos los analitos activos tienen versión final. */
  private async closeSpecimenIfComplete(specimen: LabSpecimen, actor: LabActor): Promise<void> {
    if (specimen.status !== 'en_proceso') return
    const active = await this.analyteRepository.count({ where: { testId: specimen.testId, isActive: true } })
    const finals = await this.linkRepository.count({ where: { specimenId: specimen.id, stage: 'final' } })
    if (finals >= active) await this.specimenService.markProcessed(specimen, actor)
  }

  private async alertCritical(order: ClinicalOrder, specimen: LabSpecimen, values: string[], actor: LabActor): Promise<void> {
    try {
      await this.notificationService.notifyUser({
        tenantId: actor.tenantId,
        recipientUserId: order.orderedBy,
        patientId: order.patientId,
        type: 'result',
        priority: 'high',
        title: 'Valor crítico de laboratorio',
        body: `Muestra ${specimen.accessionNumber} (${order.name}): ${values.join('; ')}. Resultado preliminar pendiente de validación.`,
        resourceType: 'clinical_order',
        resourceId: order.id,
        data: { specimenId: specimen.id, accessionNumber: specimen.accessionNumber, critical: values }
      })
    } catch (error) {
      this.logger.warn(`Critical value notification not delivered for order ${order.id}: ${(error as Error).message}`)
    }
    await this.auditService.record({
      action: 'CREATE',
      resourceType: 'lab_critical_alert',
      resourceId: specimen.id,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId: specimen.facilityId,
      afterSummary: { orderId: order.id, notifiedUserId: order.orderedBy, values }
    })
  }
}
