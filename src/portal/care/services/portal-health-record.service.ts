import { Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository, SelectQueryBuilder } from 'typeorm'
import { loadSensitiveEncounterIds } from 'src/clinical/confidentiality/clinical-confidentiality'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { parseIsoDate } from 'src/common/utils/date.util'
import { mapAttachmentToDto, mapImagingStudyToDto, mapLabResultToDto } from 'src/order/mapper/order-response.mapper'
import { Attachment } from 'src/order/model/attachment.entity'
import { ClinicalOrder } from 'src/order/model/clinical-order.entity'
import { ImagingStudy } from 'src/order/model/imaging-study.entity'
import { LabResult } from 'src/order/model/lab-result.entity'
import { Prescription } from 'src/pharmacy/model/prescription.entity'
import { PatientContext } from '../../core/interfaces/patient-context.interface'
import { PATIENT_VISIBLE_RESULT_STATUSES } from '../constants/care.constants'
import { DateRangeFilters, PortalOrderFilters } from '../interfaces/care.interface'
import {
  PortalImagingStudyResponseDto,
  PortalLabResultResponseDto,
  PortalOrderDetailResponseDto,
  PortalOrderResponseDto,
  PortalPrescriptionResponseDto
} from '../dto/response/portal-health-record-response.dto'
import { mapPortalImagingStudy, mapPortalLabResult, mapPortalOrder, mapPortalPrescription } from '../mapper/care-response.mapper'

const ORDERS_WITH_RESULTS_SQL = `
  SELECT DISTINCT order_id FROM (
    SELECT r."order_id" FROM "lab_results" r
    WHERE r."order_id" = ANY($1::uuid[]) AND r."status" = ANY($2::varchar[])
    UNION ALL
    SELECT s."order_id" FROM "imaging_studies" s
    WHERE s."order_id" = ANY($1::uuid[]) AND s."status" = ANY($2::varchar[])
  ) AS results
`

/**
 * Historia del paciente en el portal: órdenes, resultados validados (sin preliminares ni
 * versiones enmendadas), estudios de imagen y fórmulas médicas. Todo acceso queda auditado.
 * Lo que pertenece a una atención con diagnóstico confidencial (órdenes, resultados, imágenes, adjuntos, fórmulas) no
 * se entrega: el nombre del examen o del medicamento delataría el diagnóstico (ver clinical-confidentiality.ts).
 */
@Injectable()
export class PortalHealthRecordService {
  constructor(
    @InjectRepository(ClinicalOrder)
    private readonly orderRepository: Repository<ClinicalOrder>,
    @InjectRepository(LabResult)
    private readonly labResultRepository: Repository<LabResult>,
    @InjectRepository(ImagingStudy)
    private readonly imagingStudyRepository: Repository<ImagingStudy>,
    @InjectRepository(Attachment)
    private readonly attachmentRepository: Repository<Attachment>,
    @InjectRepository(Prescription)
    private readonly prescriptionRepository: Repository<Prescription>,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async listOrders(patient: PatientContext, filters: PortalOrderFilters = {}): Promise<PortalOrderResponseDto[]> {
    const where = { tenantId: patient.tenantId, patientId: patient.patientId, ...filters }
    const sensitive = await this.sensitive(patient)
    const orders = (await this.orderRepository.find({ where, order: { requestedAt: 'DESC' } })).filter(o => !sensitive.has(o.encounterId))
    const withResults = await this.ordersWithResults(orders.map(o => o.id))
    await this.audit(patient, 'clinical_order', { count: orders.length })
    return orders.map(order => mapPortalOrder(order, withResults.has(order.id)))
  }

  async getOrder(patient: PatientContext, id: string): Promise<PortalOrderDetailResponseDto> {
    const order = await this.orderRepository.findOne({ where: { id, tenantId: patient.tenantId, patientId: patient.patientId } })
    if (!order || (await this.sensitive(patient)).has(order.encounterId)) throw new NotFoundException('Order not found')

    const [labResults, imagingStudies, attachments] = await Promise.all([
      this.visibleLabResults(patient).andWhere('result.order_id = :orderId', { orderId: id }).getMany(),
      this.visibleImagingStudies(patient).andWhere('study.order_id = :orderId', { orderId: id }).getMany(),
      this.attachmentRepository.find({ where: { orderId: id, tenantId: patient.tenantId }, order: { createdAt: 'ASC' } })
    ])

    await this.audit(patient, 'clinical_order', { orderId: id }, id)
    return {
      ...mapPortalOrder(order, labResults.length > 0 || imagingStudies.length > 0),
      labResults: labResults.map(mapLabResultToDto),
      imagingStudies: imagingStudies.map(mapImagingStudyToDto),
      attachments: attachments.map(mapAttachmentToDto)
    }
  }

  async listLabResults(patient: PatientContext, range: DateRangeFilters = {}): Promise<PortalLabResultResponseDto[]> {
    const query = this.visibleLabResults(patient)
    if (range.from) query.andWhere('result.reported_at >= :from', { from: parseIsoDate(range.from, 'from') })
    if (range.to) query.andWhere('result.reported_at <= :to', { to: parseIsoDate(range.to, 'to') })
    const sensitive = await this.sensitive(patient)
    const results = (await query.orderBy('result.reported_at', 'DESC').getMany()).filter(r => !sensitive.has(r.order.encounterId))
    await this.audit(patient, 'lab_result', { count: results.length })
    return results.map(mapPortalLabResult)
  }

  async listImagingStudies(patient: PatientContext, range: DateRangeFilters = {}): Promise<PortalImagingStudyResponseDto[]> {
    const query = this.visibleImagingStudies(patient)
    if (range.from) query.andWhere('study.reported_at >= :from', { from: parseIsoDate(range.from, 'from') })
    if (range.to) query.andWhere('study.reported_at <= :to', { to: parseIsoDate(range.to, 'to') })
    const sensitive = await this.sensitive(patient)
    const studies = (await query.orderBy('study.reported_at', 'DESC').getMany()).filter(st => !sensitive.has(st.order.encounterId))
    await this.audit(patient, 'imaging_study', { count: studies.length })
    return studies.map(mapPortalImagingStudy)
  }

  async listPrescriptions(patient: PatientContext): Promise<PortalPrescriptionResponseDto[]> {
    const sensitive = await this.sensitive(patient)
    const prescriptions = (
      await this.prescriptionRepository.find({
        where: { tenantId: patient.tenantId, patientId: patient.patientId },
        relations: { lines: { medication: true } },
        order: { createdAt: 'DESC' }
      })
    ).filter(p => !sensitive.has(p.encounterId))
    await this.audit(patient, 'prescription', { count: prescriptions.length })
    return prescriptions.map(mapPortalPrescription)
  }

  private sensitive(patient: PatientContext): Promise<Set<string>> {
    return loadSensitiveEncounterIds(this.dataSource.manager, patient.tenantId, patient.patientId)
  }

  private visibleLabResults(patient: PatientContext): SelectQueryBuilder<LabResult> {
    return this.labResultRepository
      .createQueryBuilder('result')
      .innerJoinAndSelect('result.order', 'order')
      .where('result.tenant_id = :tenantId', { tenantId: patient.tenantId })
      .andWhere('order.patient_id = :patientId', { patientId: patient.patientId })
      .andWhere('result.status IN (:...visibleStatuses)', { visibleStatuses: [...PATIENT_VISIBLE_RESULT_STATUSES] })
      .andWhere('NOT EXISTS (SELECT 1 FROM "lab_results" newer WHERE newer."amends_result_id" = result.id)')
  }

  private visibleImagingStudies(patient: PatientContext): SelectQueryBuilder<ImagingStudy> {
    return this.imagingStudyRepository
      .createQueryBuilder('study')
      .innerJoinAndSelect('study.order', 'order')
      .where('study.tenant_id = :tenantId', { tenantId: patient.tenantId })
      .andWhere('order.patient_id = :patientId', { patientId: patient.patientId })
      .andWhere('study.status IN (:...visibleStatuses)', { visibleStatuses: [...PATIENT_VISIBLE_RESULT_STATUSES] })
      .andWhere('NOT EXISTS (SELECT 1 FROM "imaging_studies" newer WHERE newer."amends_study_id" = study.id)')
  }

  private async ordersWithResults(orderIds: string[]): Promise<Set<string>> {
    if (orderIds.length === 0) return new Set()
    const rows: Array<{ order_id: string }> = await this.dataSource.query(ORDERS_WITH_RESULTS_SQL, [orderIds, [...PATIENT_VISIBLE_RESULT_STATUSES]])
    return new Set(rows.map(row => row.order_id))
  }

  private async audit(
    patient: PatientContext,
    resourceType: string,
    summary: Record<string, unknown>,
    resourceId: string | null = null
  ): Promise<void> {
    await this.auditService.record({
      action: 'READ',
      resourceType,
      resourceId,
      tenantId: patient.tenantId,
      actorUserId: patient.userId,
      afterSummary: { ...summary, patientId: patient.patientId, via: 'portal' }
    })
  }
}
