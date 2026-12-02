import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { ClinicalOrder } from 'src/order/model/clinical-order.entity'
import { OrderService } from 'src/order/order.service'
import {
  LAB_ACCESSION_PADDING,
  LAB_ACCESSION_PREFIX,
  LAB_SPECIMEN_SEQUENCE_SCOPE,
  LAB_SPECIMEN_TRANSITIONS,
  LabSpecimenStatus
} from '../constants/lab.constants'
import { CollectLabSpecimenRequestDto, CreateLabSpecimenRequestDto, RejectLabSpecimenRequestDto } from '../dto/request/lab-specimen-request.dto'
import { LabRejectionResponseDto, LabSpecimenResponseDto } from '../dto/response/lab-response.dto'
import { LabActor, LabSpecimenFilters } from '../interfaces/lab.interface'
import { mapLabSpecimenToDto } from '../mapper/lab-response.mapper'
import { LabSpecimen } from '../model/lab-specimen.entity'
import { LabTest } from '../model/lab-test.entity'
import { requireFacility } from './lab-context.util'

// Mismo patrón UPSERT que SequenceService; SequenceScope no incluye 'lab_specimen'
const NEXT_ACCESSION_SQL = `
  INSERT INTO "tenant_sequences" ("tenant_id", "scope", "period", "last_value")
  VALUES ($1, $2, $3, 1)
  ON CONFLICT ("tenant_id", "scope", "period")
  DO UPDATE SET "last_value" = "tenant_sequences"."last_value" + 1, "updated_at" = now()
  RETURNING "last_value"
`

/** Toma, recepción, procesamiento y rechazo de muestras. */
@Injectable()
export class LabSpecimenService {
  constructor(
    @InjectRepository(LabSpecimen)
    private readonly specimenRepository: Repository<LabSpecimen>,
    @InjectRepository(LabTest)
    private readonly testRepository: Repository<LabTest>,
    @InjectRepository(ClinicalOrder)
    private readonly orderRepository: Repository<ClinicalOrder>,
    private readonly orderService: OrderService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async create(dto: CreateLabSpecimenRequestDto, actor: LabActor): Promise<LabSpecimenResponseDto> {
    const facilityId = requireFacility(actor)
    const order = await this.getLabOrderOrFail(dto.orderId, actor)
    const test = dto.testId
      ? await this.testRepository.findOne({ where: { id: dto.testId, tenantId: actor.tenantId } })
      : await this.testRepository.findOne({ where: { code: order.code.trim().toUpperCase(), tenantId: actor.tenantId } })
    if (!test) throw new BadRequestException('Lab test not found in catalog (send testId or register the order code)')
    if (!test.isActive) throw new ConflictException('Lab test is inactive')

    const saved = await this.auditService.audited(
      manager => this.insertSpecimen(manager, { order, test, facilityId, actor, notes: dto.notes ?? null, recollectionOfId: null }),
      saved => ({
        action: 'CREATE',
        resourceType: 'lab_specimen',
        resourceId: saved.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId,
        afterSummary: { orderId: order.id, testCode: test.code, accessionNumber: saved.accessionNumber, status: saved.status }
      })
    )
    return this.findById(saved.id, actor, false)
  }

  async list(filters: LabSpecimenFilters, actor: LabActor): Promise<LabSpecimenResponseDto[]> {
    const facilityId = requireFacility(actor)
    const query = this.specimenRepository
      .createQueryBuilder('specimen')
      .leftJoinAndSelect('specimen.test', 'test')
      .where('specimen.tenant_id = :tenantId', { tenantId: actor.tenantId })
      .andWhere('specimen.facility_id = :facilityId', { facilityId })
    if (filters.orderId) query.andWhere('specimen.order_id = :orderId', { orderId: filters.orderId })
    if (filters.status) query.andWhere('specimen.status = :status', { status: filters.status })
    const items = await query.orderBy('specimen.createdAt', 'DESC').take(500).getMany()

    await this.auditService.record({
      action: 'READ',
      resourceType: 'lab_specimen',
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      facilityId,
      afterSummary: { filters: { ...filters }, count: items.length }
    })
    return items.map(mapLabSpecimenToDto)
  }

  async findById(id: string, actor: LabActor, audit = true): Promise<LabSpecimenResponseDto> {
    const specimen = await this.getOrFail(id, actor)
    if (audit) {
      await this.auditService.record({
        action: 'READ',
        resourceType: 'lab_specimen',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId
      })
    }
    return mapLabSpecimenToDto(specimen)
  }

  async collect(id: string, dto: CollectLabSpecimenRequestDto, actor: LabActor): Promise<LabSpecimenResponseDto> {
    const specimen = await this.getOrFail(id, actor)
    await this.getLabOrderOrFail(specimen.orderId, actor)
    const collectedAt = dto.collectedAt ? new Date(dto.collectedAt) : new Date()
    if (Number.isNaN(collectedAt.getTime()) || collectedAt.getTime() > Date.now() + 60_000) {
      throw new BadRequestException('collectedAt must be a valid past date')
    }
    const before = this.transition(specimen, 'tomada')
    specimen.collectedBy = actor.userId
    specimen.collectedAt = collectedAt
    await this.saveAndAudit(specimen, before, actor)
    return this.findById(id, actor, false)
  }

  async receive(id: string, actor: LabActor): Promise<LabSpecimenResponseDto> {
    const specimen = await this.getOrFail(id, actor)
    const order = await this.getLabOrderOrFail(specimen.orderId, actor)
    const before = this.transition(specimen, 'recibida')
    specimen.receivedBy = actor.userId
    specimen.receivedAt = new Date()
    await this.saveAndAudit(specimen, before, actor)

    // Primera muestra recibida: la orden pasa a in_progress
    if (order.status === 'requested') {
      await this.orderService.updateStatus(order.id, { status: 'in_progress' }, actor.tenantId, specimen.facilityId, actor.userId)
    }
    return this.findById(id, actor, false)
  }

  async startProcessing(id: string, actor: LabActor): Promise<LabSpecimenResponseDto> {
    const specimen = await this.getOrFail(id, actor)
    await this.getLabOrderOrFail(specimen.orderId, actor)
    await this.markInProcess(specimen, actor)
    return this.findById(id, actor, false)
  }

  /** Rechaza la muestra y genera automáticamente la nueva toma. */
  async reject(id: string, dto: RejectLabSpecimenRequestDto, actor: LabActor): Promise<LabRejectionResponseDto> {
    const facilityId = requireFacility(actor)
    const specimen = await this.getOrFail(id, actor)
    const order = await this.getLabOrderOrFail(specimen.orderId, actor)
    const before = this.transition(specimen, 'rechazada')

    const recollection = await this.dataSource.transaction(async manager => {
      specimen.rejectedBy = actor.userId
      specimen.rejectedAt = new Date()
      specimen.rejectionReason = dto.reason
      specimen.rejectionNotes = dto.notes ?? null
      await manager.getRepository(LabSpecimen).save(this.strip(specimen))
      const created = await this.insertSpecimen(manager, {
        order,
        test: specimen.test,
        facilityId,
        actor,
        notes: `Nueva toma por rechazo (${dto.reason}) de ${specimen.accessionNumber}`,
        recollectionOfId: specimen.id
      })
      await this.auditTransition(specimen, before, actor, { reason: dto.reason, recollectionId: created.id }, manager)
      return created
    })

    return { rejected: await this.findById(id, actor, false), recollection: await this.findById(recollection.id, actor, false) }
  }

  /** recibida → en_proceso (idempotente si ya está en proceso). */
  async markInProcess(specimen: LabSpecimen, actor: LabActor): Promise<void> {
    if (specimen.status === 'en_proceso') return
    const before = this.transition(specimen, 'en_proceso')
    specimen.processingStartedAt = new Date()
    await this.saveAndAudit(specimen, before, actor)
  }

  async markProcessed(specimen: LabSpecimen, actor: LabActor): Promise<void> {
    const before = this.transition(specimen, 'procesada')
    specimen.processedAt = new Date()
    await this.saveAndAudit(specimen, before, actor)
  }

  async getOrFail(id: string, actor: LabActor): Promise<LabSpecimen> {
    const facilityId = requireFacility(actor)
    const specimen = await this.specimenRepository.findOne({
      where: { id, tenantId: actor.tenantId, facilityId },
      relations: { test: true }
    })
    if (!specimen) throw new NotFoundException('Specimen not found')
    return specimen
  }

  /** Orden de laboratorio del tenant/sede y no cancelada. */
  async getLabOrderOrFail(orderId: string, actor: LabActor): Promise<ClinicalOrder> {
    const facilityId = requireFacility(actor)
    const order = await this.orderRepository.findOne({ where: { id: orderId, tenantId: actor.tenantId, facilityId } })
    if (!order) throw new NotFoundException('Order not found')
    if (order.orderType !== 'lab') throw new BadRequestException('Order is not a laboratory order')
    if (order.status === 'cancelled') throw new ConflictException('Order is cancelled')
    return order
  }

  private transition(specimen: LabSpecimen, next: LabSpecimenStatus): LabSpecimenStatus {
    const current = specimen.status
    if (!LAB_SPECIMEN_TRANSITIONS[current].includes(next)) {
      throw new ConflictException(`Specimen cannot move from ${current} to ${next}`)
    }
    specimen.status = next
    return current
  }

  private async insertSpecimen(
    manager: EntityManager,
    input: { order: ClinicalOrder; test: LabTest; facilityId: string; actor: LabActor; notes: string | null; recollectionOfId: string | null }
  ): Promise<LabSpecimen> {
    const accessionNumber = await this.nextAccession(manager, input.actor.tenantId, new Date())
    const repository = manager.getRepository(LabSpecimen)
    return repository.save(
      repository.create({
        tenantId: input.actor.tenantId,
        facilityId: input.facilityId,
        orderId: input.order.id,
        testId: input.test.id,
        accessionNumber,
        specimenType: input.test.specimenType,
        container: input.test.container,
        status: 'pendiente_toma',
        notes: input.notes,
        recollectionOfId: input.recollectionOfId,
        createdBy: input.actor.userId
      })
    )
  }

  private async nextAccession(manager: EntityManager, tenantId: string, now: Date): Promise<string> {
    const period = String(now.getUTCFullYear())
    const rows: Array<{ last_value: number | string }> = await manager.query(NEXT_ACCESSION_SQL, [tenantId, LAB_SPECIMEN_SEQUENCE_SCOPE, period])
    return `${LAB_ACCESSION_PREFIX}${period}${String(Number(rows[0].last_value)).padStart(LAB_ACCESSION_PADDING, '0')}`
  }

  /** Guarda el cambio de estado y su auditoría en una sola transacción. */
  private async saveAndAudit(specimen: LabSpecimen, before: LabSpecimenStatus, actor: LabActor): Promise<void> {
    await this.dataSource.transaction(async manager => {
      await manager.withRepository(this.specimenRepository).save(this.strip(specimen))
      await this.auditTransition(specimen, before, actor, {}, manager)
    })
  }

  private strip(specimen: LabSpecimen): LabSpecimen {
    const copy = { ...specimen } as Partial<LabSpecimen>
    delete copy.test
    delete copy.order
    return copy as LabSpecimen
  }

  private async auditTransition(
    specimen: LabSpecimen,
    before: LabSpecimenStatus,
    actor: LabActor,
    extra: Record<string, unknown>,
    manager: EntityManager
  ): Promise<void> {
    await this.auditService.record(
      {
        action: 'STATE_CHANGE',
        resourceType: 'lab_specimen',
        resourceId: specimen.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: specimen.facilityId,
        beforeSummary: { status: before },
        afterSummary: { status: specimen.status, accessionNumber: specimen.accessionNumber, ...extra }
      },
      manager
    )
  }
}
