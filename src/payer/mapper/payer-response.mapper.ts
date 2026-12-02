import { InsuranceCoverage } from '../../patient/model/insurance-coverage.entity'
import { PayerCoverageResponseDto, PayerResponseDto } from '../dto/response/payer-response.dto'
import { Payer } from '../model/payer.entity'

export function mapPayerToDto(payer: Payer): PayerResponseDto {
  return {
    id: payer.id,
    code: payer.code,
    nit: payer.nit,
    verificationDigit: payer.verificationDigit,
    name: payer.name,
    type: payer.type,
    status: payer.status,
    regime: payer.regime,
    habilitationCode: payer.habilitationCode,
    address: payer.address,
    city: payer.city,
    phone: payer.phone,
    filingEmail: payer.filingEmail,
    websiteUrl: payer.websiteUrl,
    paymentTermDays: payer.paymentTermDays,
    notes: payer.notes,
    createdAt: payer.createdAt,
    updatedAt: payer.updatedAt
  }
}

export function mapCoverageToDto(coverage: InsuranceCoverage): PayerCoverageResponseDto {
  const patient = coverage.patient
  const patientName = patient ? [patient.firstname, patient.middlename, patient.lastname, patient.secondlastname].filter(Boolean).join(' ') : ''
  return {
    id: coverage.id,
    patientId: coverage.patientId,
    patientName,
    identificationType: patient?.identificationType ?? '',
    identification: patient?.identification ?? '',
    payerId: coverage.payerId,
    providerName: coverage.providerName,
    policyNumber: coverage.policyNumber,
    planName: coverage.planName,
    validFrom: coverage.validFrom,
    validTo: coverage.validTo,
    isActive: coverage.isActive
  }
}
