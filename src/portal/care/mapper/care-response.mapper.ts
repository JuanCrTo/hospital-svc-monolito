import { mapAppointmentToDto } from 'src/appointment/mapper/appointment-response.mapper'
import { Appointment } from 'src/appointment/model/appointment.entity'
import { mapImagingStudyToDto, mapLabResultToDto } from 'src/order/mapper/order-response.mapper'
import { ClinicalOrder } from 'src/order/model/clinical-order.entity'
import { ImagingStudy } from 'src/order/model/imaging-study.entity'
import { LabResult } from 'src/order/model/lab-result.entity'
import { Prescription } from 'src/pharmacy/model/prescription.entity'
import { PortalAppointmentResponseDto } from '../dto/response/portal-appointment-response.dto'
import {
  PortalImagingStudyResponseDto,
  PortalLabResultResponseDto,
  PortalOrderResponseDto,
  PortalPrescriptionResponseDto
} from '../dto/response/portal-health-record-response.dto'

export interface AppointmentEnrichment {
  providerName: string | null
  providerProfileId: string | null
  facilityName: string | null
  facilityTimezone: string | null
  changeable: boolean
}

export function mapPortalAppointment(appointment: Appointment, extra: AppointmentEnrichment): PortalAppointmentResponseDto {
  return {
    ...mapAppointmentToDto(appointment),
    providerName: extra.providerName,
    providerProfileId: extra.providerProfileId,
    facilityName: extra.facilityName,
    facilityTimezone: extra.facilityTimezone,
    canCancel: extra.changeable,
    canReschedule: extra.changeable
  }
}

export function mapPortalOrder(order: ClinicalOrder, hasResults: boolean): PortalOrderResponseDto {
  return {
    id: order.id,
    facilityId: order.facilityId,
    orderType: order.orderType,
    code: order.code,
    name: order.name,
    priority: order.priority,
    status: order.status,
    requestedAt: order.requestedAt,
    completedAt: order.completedAt,
    hasResults
  }
}

/** Requiere la relación `order` cargada. */
export function mapPortalLabResult(result: LabResult): PortalLabResultResponseDto {
  return { ...mapLabResultToDto(result), orderName: result.order?.name }
}

/** Requiere la relación `order` cargada. */
export function mapPortalImagingStudy(study: ImagingStudy): PortalImagingStudyResponseDto {
  return { ...mapImagingStudyToDto(study), orderName: study.order?.name }
}

/** Requiere `lines.medication` cargado. */
export function mapPortalPrescription(prescription: Prescription): PortalPrescriptionResponseDto {
  return {
    id: prescription.id,
    facilityId: prescription.facilityId,
    encounterId: prescription.encounterId,
    instructions: prescription.instructions,
    createdAt: prescription.createdAt,
    lines: (prescription.lines ?? []).map(line => ({
      medicationId: line.medicationId,
      medicationName: line.medication?.name,
      concentration: line.medication?.concentration,
      dosage: line.dosage,
      frequency: line.frequency,
      quantity: line.quantity,
      instructions: line.instructions
    }))
  }
}
