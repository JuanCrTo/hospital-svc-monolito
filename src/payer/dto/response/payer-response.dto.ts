import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { PAYER_REGIMES, PAYER_STATUSES, PAYER_TYPES, PayerRegime, PayerStatus, PayerType } from '../../constants/payer.constants'

export class PayerResponseDto {
  @ApiProperty({ format: 'uuid' }) id: string
  @ApiProperty() code: string
  @ApiProperty() nit: string
  @ApiPropertyOptional({ nullable: true }) verificationDigit: string | null
  @ApiProperty() name: string
  @ApiProperty({ enum: PAYER_TYPES }) type: PayerType
  @ApiProperty({ enum: PAYER_STATUSES }) status: PayerStatus
  @ApiPropertyOptional({ enum: PAYER_REGIMES, nullable: true }) regime: PayerRegime | null
  @ApiPropertyOptional({ nullable: true }) habilitationCode: string | null
  @ApiPropertyOptional({ nullable: true }) address: string | null
  @ApiPropertyOptional({ nullable: true }) city: string | null
  @ApiPropertyOptional({ nullable: true }) phone: string | null
  @ApiPropertyOptional({ nullable: true }) filingEmail: string | null
  @ApiPropertyOptional({ nullable: true }) websiteUrl: string | null
  @ApiProperty() paymentTermDays: number
  @ApiPropertyOptional({ nullable: true }) notes: string | null
  @ApiProperty() createdAt: Date
  @ApiProperty() updatedAt: Date
}

export class PayerCoverageResponseDto {
  @ApiProperty({ format: 'uuid' }) id: string
  @ApiProperty({ format: 'uuid' }) patientId: string
  @ApiProperty() patientName: string
  @ApiProperty() identificationType: string
  @ApiProperty() identification: string
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) payerId: string | null
  @ApiProperty() providerName: string
  @ApiProperty() policyNumber: string
  @ApiPropertyOptional({ nullable: true }) planName: string | null
  @ApiProperty() validFrom: string
  @ApiPropertyOptional({ nullable: true }) validTo: string | null
  @ApiProperty() isActive: boolean
}

export class LinkCoveragesResponseDto {
  @ApiProperty() dryRun: boolean
  @ApiProperty({ description: 'Coberturas sin pagador cuyo provider_name coincide' }) matched: number
  @ApiProperty({ description: 'Coberturas actualizadas (0 en dryRun)' }) linked: number
  @ApiProperty({ type: [PayerCoverageResponseDto] }) coverages: PayerCoverageResponseDto[]
}

export class PayerCountDto {
  @ApiProperty() key: string
  @ApiProperty() count: number
}

export class PayerActiveCoveragesDto {
  @ApiProperty({ format: 'uuid' }) payerId: string
  @ApiProperty() code: string
  @ApiProperty() name: string
  @ApiProperty() activeCoverages: number
}

export class PayerSummaryResponseDto {
  @ApiProperty() total: number
  @ApiProperty({ type: [PayerCountDto] }) byType: PayerCountDto[]
  @ApiProperty({ type: [PayerCountDto] }) byStatus: PayerCountDto[]
  @ApiProperty({ type: [PayerActiveCoveragesDto] }) activeCoveragesByPayer: PayerActiveCoveragesDto[]
  @ApiProperty({ description: 'Coberturas activas aún sin pagador vinculado' }) unlinkedActiveCoverages: number
}
