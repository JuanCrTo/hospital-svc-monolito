import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
export class PrescriptionResponseDto {
  @ApiProperty() id: string
  @ApiProperty() encounterId: string
  @ApiProperty() patientId: string
  @ApiProperty({ enum: ['activa', 'dispensada', 'anulada'], description: 'Una prescripción se dispensa una sola vez' }) status: string
  @ApiPropertyOptional({ nullable: true }) dispensedAt: Date | null
  @ApiPropertyOptional({ nullable: true }) cancelledAt: Date | null
  @ApiPropertyOptional({ nullable: true }) cancelReason: string | null
  @ApiProperty() createdAt: Date
  @ApiProperty() lines: Array<{
    medicationId: string
    dosage: string
    frequency: string
    doseAmount: number | null
    doseUnit: string | null
    route: string | null
    frequencyHours: number | null
    durationDays: number | null
    quantity: number
    instructions: string | null
  }>
}
