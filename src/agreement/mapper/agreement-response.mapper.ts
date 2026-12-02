import { AGREEMENT_TRANSITIONS, AgreementEffectiveStatus } from '../constants/agreement.constants'
import { AgreementResponseDto, AgreementTariffResponseDto } from '../dto/response/agreement-response.dto'
import { AgreementTariff } from '../model/agreement-tariff.entity'
import { Agreement } from '../model/agreement.entity'

/** Fecha local YYYY-MM-DD. */
export function todayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Estado efectivo: un vigente cuya vigencia ya terminó se reporta como 'vencido'. */
export function effectiveStatus(agreement: Pick<Agreement, 'status' | 'validTo'>, today: string = todayIso()): AgreementEffectiveStatus {
  return agreement.status === 'vigente' && agreement.validTo < today ? 'vencido' : agreement.status
}

export function mapTariffToDto(tariff: AgreementTariff): AgreementTariffResponseDto {
  return {
    id: tariff.id,
    serviceCode: tariff.serviceCode,
    codeSystem: tariff.codeSystem,
    description: tariff.description,
    serviceType: tariff.serviceType,
    agreedValue: tariff.agreedValue,
    manualPercent: tariff.manualPercent,
    requiresAuthorization: tariff.requiresAuthorization,
    maxQuantity: tariff.maxQuantity
  }
}

export function mapAgreementToDto(agreement: Agreement): AgreementResponseDto {
  return {
    id: agreement.id,
    code: agreement.code,
    name: agreement.name,
    payerId: agreement.payerId,
    payer: agreement.payer ? { id: agreement.payer.id, code: agreement.payer.code, nit: agreement.payer.nit, name: agreement.payer.name } : undefined,
    modality: agreement.modality,
    regime: agreement.regime,
    validFrom: agreement.validFrom,
    validTo: agreement.validTo,
    baseManual: agreement.baseManual,
    manualAdjustmentPercent: agreement.manualAdjustmentPercent,
    ceilingValue: agreement.ceilingValue,
    assignedPopulation: agreement.assignedPopulation,
    capitationValue: agreement.capitationValue,
    paymentTermDays: agreement.paymentTermDays,
    requiresPriorAuthorization: agreement.requiresPriorAuthorization,
    status: agreement.status,
    effectiveStatus: effectiveStatus(agreement),
    allowedTransitions: AGREEMENT_TRANSITIONS[agreement.status] ?? [],
    facilities: (agreement.facilities ?? []).map(f => ({ id: f.id, name: f.name })),
    tariffs: agreement.tariffs?.map(mapTariffToDto),
    supportDocument: agreement.supportDocument,
    notes: agreement.notes,
    statusReason: agreement.statusReason,
    statusChangedAt: agreement.statusChangedAt,
    createdAt: agreement.createdAt,
    updatedAt: agreement.updatedAt
  }
}
