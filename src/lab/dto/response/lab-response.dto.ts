import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { LabResultResponseDto } from 'src/order/dto/response/lab-result-response.dto'

export class LabReferenceRangeResponseDto {
  @ApiProperty() id: string
  @ApiPropertyOptional({ nullable: true }) sex: string | null
  @ApiPropertyOptional({ nullable: true }) ageMinYears: number | null
  @ApiPropertyOptional({ nullable: true }) ageMaxYears: number | null
  @ApiPropertyOptional({ nullable: true }) minValue: number | null
  @ApiPropertyOptional({ nullable: true }) maxValue: number | null
  @ApiPropertyOptional({ nullable: true }) criticalLow: number | null
  @ApiPropertyOptional({ nullable: true }) criticalHigh: number | null
}

export class LabAnalyteResponseDto {
  @ApiProperty() id: string
  @ApiProperty() code: string
  @ApiProperty() name: string
  @ApiPropertyOptional({ nullable: true }) unit: string | null
  @ApiProperty() sortOrder: number
  @ApiProperty() isActive: boolean
  @ApiProperty({ type: [LabReferenceRangeResponseDto] }) ranges: LabReferenceRangeResponseDto[]
}

export class LabTestResponseDto {
  @ApiProperty() id: string
  @ApiProperty() code: string
  @ApiProperty() name: string
  @ApiProperty() section: string
  @ApiProperty() specimenType: string
  @ApiPropertyOptional({ nullable: true }) container: string | null
  @ApiPropertyOptional({ nullable: true }) volumeMl: number | null
  @ApiProperty() fastingRequired: boolean
  @ApiProperty() tatHours: number
  @ApiProperty() isActive: boolean
  @ApiProperty({ type: [LabAnalyteResponseDto] }) analytes: LabAnalyteResponseDto[]
  @ApiProperty() createdAt: Date
  @ApiProperty() updatedAt: Date
}

export class LabSpecimenResponseDto {
  @ApiProperty() id: string
  @ApiProperty() orderId: string
  @ApiProperty() testId: string
  @ApiPropertyOptional({ nullable: true }) testCode: string | null
  @ApiPropertyOptional({ nullable: true }) testName: string | null
  @ApiPropertyOptional({ nullable: true }) section: string | null
  @ApiProperty() accessionNumber: string
  @ApiProperty() specimenType: string
  @ApiPropertyOptional({ nullable: true }) container: string | null
  @ApiProperty() status: string
  @ApiPropertyOptional({ nullable: true }) collectedBy: string | null
  @ApiPropertyOptional({ nullable: true }) collectedAt: Date | null
  @ApiPropertyOptional({ nullable: true }) receivedBy: string | null
  @ApiPropertyOptional({ nullable: true }) receivedAt: Date | null
  @ApiPropertyOptional({ nullable: true }) processingStartedAt: Date | null
  @ApiPropertyOptional({ nullable: true }) processedAt: Date | null
  @ApiPropertyOptional({ nullable: true }) rejectedBy: string | null
  @ApiPropertyOptional({ nullable: true }) rejectedAt: Date | null
  @ApiPropertyOptional({ nullable: true }) rejectionReason: string | null
  @ApiPropertyOptional({ nullable: true }) rejectionNotes: string | null
  @ApiPropertyOptional({ nullable: true }) recollectionOfId: string | null
  @ApiPropertyOptional({ nullable: true }) notes: string | null
  @ApiProperty() createdAt: Date
}

export class LabRejectionResponseDto {
  @ApiProperty({ type: LabSpecimenResponseDto }) rejected: LabSpecimenResponseDto
  @ApiProperty({ type: LabSpecimenResponseDto, description: 'Nueva toma generada' }) recollection: LabSpecimenResponseDto
}

export class LabWorklistItemResponseDto extends LabSpecimenResponseDto {
  @ApiProperty() patientId: string
  @ApiProperty() orderPriority: string
  @ApiProperty() orderedBy: string
  @ApiProperty() tatHours: number
  @ApiProperty() elapsedHours: number
  @ApiProperty() overdue: boolean
}

export class LabSpecimenResultResponseDto {
  @ApiProperty() specimenId: string
  @ApiProperty() analyteId: string
  @ApiProperty() stage: string
  @ApiProperty() isCritical: boolean
  @ApiProperty({ type: LabResultResponseDto }) result: LabResultResponseDto
  @ApiProperty({ description: 'true si el preliminar ya tiene versión final' }) validated: boolean
}

export class LabStatusCountDto {
  @ApiProperty() status: string
  @ApiProperty() count: number
}

export class LabReasonCountDto {
  @ApiProperty() reason: string
  @ApiProperty() count: number
}

export class LabSectionTatDto {
  @ApiProperty() section: string
  @ApiProperty() processed: number
  @ApiPropertyOptional({ nullable: true }) avgTatHours: number | null
  @ApiPropertyOptional({ nullable: true }) withinTargetPct: number | null
}

export class LabMetricsResponseDto {
  @ApiProperty() from: string
  @ApiProperty() to: string
  @ApiProperty() totalSpecimens: number
  @ApiProperty({ type: [LabStatusCountDto] }) byStatus: LabStatusCountDto[]
  @ApiProperty() rejectionRatePct: number
  @ApiProperty({ type: [LabReasonCountDto] }) rejectionReasons: LabReasonCountDto[]
  @ApiProperty({ type: [LabSectionTatDto] }) tatBySection: LabSectionTatDto[]
  @ApiProperty() criticalResults: number
}
