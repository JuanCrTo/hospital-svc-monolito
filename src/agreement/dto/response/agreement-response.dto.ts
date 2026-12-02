import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  AGREEMENT_EFFECTIVE_STATUSES,
  AGREEMENT_MODALITIES,
  AGREEMENT_REGIMES,
  AGREEMENT_STATUSES,
  AgreementEffectiveStatus,
  AgreementModality,
  AgreementRegime,
  AgreementStatus,
  TARIFF_CODE_SYSTEMS,
  TARIFF_MANUALS,
  TARIFF_SERVICE_TYPES,
  TariffCodeSystem,
  TariffManual,
  TariffServiceType
} from '../../constants/agreement.constants'

export class AgreementPayerSummaryDto {
  @ApiProperty() id: string
  @ApiProperty() code: string
  @ApiProperty() nit: string
  @ApiProperty() name: string
}

export class AgreementFacilitySummaryDto {
  @ApiProperty() id: string
  @ApiProperty() name: string
}

export class AgreementTariffResponseDto {
  @ApiProperty() id: string
  @ApiProperty() serviceCode: string
  @ApiProperty({ enum: TARIFF_CODE_SYSTEMS }) codeSystem: TariffCodeSystem
  @ApiProperty() description: string
  @ApiProperty({ enum: TARIFF_SERVICE_TYPES }) serviceType: TariffServiceType
  @ApiPropertyOptional({ nullable: true }) agreedValue: number | null
  @ApiPropertyOptional({ nullable: true }) manualPercent: number | null
  @ApiProperty() requiresAuthorization: boolean
  @ApiPropertyOptional({ nullable: true }) maxQuantity: number | null
}

export class AgreementResponseDto {
  @ApiProperty() id: string
  @ApiProperty() code: string
  @ApiProperty() name: string
  @ApiProperty() payerId: string
  @ApiPropertyOptional({ type: AgreementPayerSummaryDto }) payer?: AgreementPayerSummaryDto
  @ApiProperty({ enum: AGREEMENT_MODALITIES }) modality: AgreementModality
  @ApiProperty({ enum: AGREEMENT_REGIMES }) regime: AgreementRegime
  @ApiProperty() validFrom: string
  @ApiProperty() validTo: string
  @ApiProperty({ enum: TARIFF_MANUALS }) baseManual: TariffManual
  @ApiProperty() manualAdjustmentPercent: number
  @ApiPropertyOptional({ nullable: true }) ceilingValue: number | null
  @ApiPropertyOptional({ nullable: true }) assignedPopulation: number | null
  @ApiPropertyOptional({ nullable: true }) capitationValue: number | null
  @ApiProperty() paymentTermDays: number
  @ApiProperty() requiresPriorAuthorization: boolean
  @ApiProperty({ enum: AGREEMENT_STATUSES }) status: AgreementStatus
  @ApiProperty({ enum: AGREEMENT_EFFECTIVE_STATUSES, description: "Incluye 'vencido' calculado" }) effectiveStatus: AgreementEffectiveStatus
  @ApiProperty({ type: [String], enum: AGREEMENT_STATUSES }) allowedTransitions: AgreementStatus[]
  @ApiProperty({ type: [AgreementFacilitySummaryDto], description: 'Vacío = todas las sedes' }) facilities: AgreementFacilitySummaryDto[]
  @ApiPropertyOptional({ type: [AgreementTariffResponseDto] }) tariffs?: AgreementTariffResponseDto[]
  @ApiPropertyOptional({ nullable: true }) supportDocument: string | null
  @ApiPropertyOptional({ nullable: true }) notes: string | null
  @ApiPropertyOptional({ nullable: true }) statusReason: string | null
  @ApiPropertyOptional({ nullable: true }) statusChangedAt: Date | null
  @ApiProperty() createdAt: Date
  @ApiProperty() updatedAt: Date
}

export class AgreementQuoteResponseDto {
  @ApiProperty({ description: 'Hay convenio vigente aplicable' }) found: boolean
  @ApiPropertyOptional({ nullable: true }) agreementId: string | null
  @ApiPropertyOptional({ nullable: true }) agreementCode: string | null
  @ApiPropertyOptional({ nullable: true, enum: AGREEMENT_MODALITIES }) modality: AgreementModality | null
  @ApiProperty() serviceCode: string
  @ApiProperty() date: string
  @ApiPropertyOptional({ nullable: true, enum: ['agreed', 'manual'], description: 'agreed: valor fijo; manual: facturación calcula' })
  basis: 'agreed' | 'manual' | null
  @ApiPropertyOptional({ nullable: true }) price: number | null
  @ApiPropertyOptional({ nullable: true, enum: TARIFF_MANUALS }) manual: TariffManual | null
  @ApiPropertyOptional({ nullable: true, description: '% del manual a aplicar (línea pactada)' }) manualPercent: number | null
  @ApiPropertyOptional({ nullable: true, description: 'Ajuste +/- % del convenio sobre el manual' }) manualAdjustmentPercent: number | null
  @ApiProperty() tariffLineFound: boolean
  @ApiPropertyOptional({ nullable: true }) tariffId: string | null
  @ApiPropertyOptional({ nullable: true }) description: string | null
  @ApiProperty() requiresAuthorization: boolean
  @ApiPropertyOptional({ nullable: true }) maxQuantity: number | null
  @ApiPropertyOptional({ nullable: true, description: 'Tipo de servicio de la tarifa (consulta, procedimiento...): base de la regla de copago' })
  serviceType: string | null
  @ApiPropertyOptional({ nullable: true }) message: string | null
}

export class AgreementExpiringResponseDto {
  @ApiProperty({ type: AgreementResponseDto }) agreement: AgreementResponseDto
  @ApiProperty() daysToExpire: number
}

export class AgreementConsumptionResponseDto {
  @ApiProperty() agreementId: string
  @ApiPropertyOptional({ nullable: true }) ceilingValue: number | null
  @ApiPropertyOptional({ nullable: true, description: 'Pendiente de integración con facturación; usa billedValue si se envía' })
  consumedValue: number | null
  @ApiPropertyOptional({ nullable: true }) remainingValue: number | null
  @ApiPropertyOptional({ nullable: true }) consumedPercent: number | null
  @ApiProperty({ enum: ['ok', 'warning', 'exceeded', 'no_ceiling', 'unknown'] }) alert: 'ok' | 'warning' | 'exceeded' | 'no_ceiling' | 'unknown'
  @ApiProperty() pendingIntegration: boolean
}
