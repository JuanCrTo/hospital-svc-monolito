import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { BACKGROUND_RELATIONSHIPS, BACKGROUND_STATUSES, BACKGROUND_TYPES, TOXIC_SUBSTANCES } from '../../constants/clinical-background.constants'

export class ObstetricDataResponseDto {
  @ApiPropertyOptional() gravidity?: number
  @ApiPropertyOptional() parity?: number
  @ApiPropertyOptional() abortions?: number
  @ApiPropertyOptional() cesareans?: number
  @ApiPropertyOptional() ectopic?: number
  @ApiPropertyOptional() livingChildren?: number
  @ApiPropertyOptional() menarcheAge?: number
  @ApiPropertyOptional() lastMenstrualPeriod?: string
  @ApiPropertyOptional() menopauseAge?: number
  @ApiPropertyOptional() contraceptiveMethod?: string
}

export class BackgroundResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ format: 'uuid', nullable: true })
  encounterId: string | null

  @ApiProperty({ enum: BACKGROUND_TYPES })
  type: string

  @ApiProperty()
  description: string

  @ApiProperty({ nullable: true })
  cie10Code: string | null

  @ApiProperty({ nullable: true, example: '2018-05-01' })
  onsetDate: string | null

  @ApiProperty({ nullable: true })
  onsetAge: number | null

  @ApiProperty({ enum: BACKGROUND_STATUSES })
  status: string

  @ApiProperty({ enum: BACKGROUND_RELATIONSHIPS, nullable: true })
  relationship: string | null

  @ApiProperty({ enum: TOXIC_SUBSTANCES, nullable: true })
  substance: string | null

  @ApiProperty({ nullable: true })
  frequency: string | null

  @ApiProperty({ nullable: true })
  quantity: string | null

  @ApiProperty({ type: ObstetricDataResponseDto, nullable: true })
  obstetricData: ObstetricDataResponseDto | null

  @ApiProperty({ nullable: true })
  notes: string | null

  @ApiPropertyOptional({ format: 'uuid', description: 'Solo para el personal' })
  recordedBy?: string

  @ApiPropertyOptional({ nullable: true })
  voidedAt?: Date | null

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  voidedBy?: string | null

  @ApiPropertyOptional({ nullable: true })
  voidReason?: string | null

  @ApiProperty()
  createdAt: Date

  @ApiProperty()
  updatedAt: Date

  @ApiProperty({ example: 2, description: 'Versión actual (envíela al editar para evitar sobrescrituras)' })
  version: number
}

export class BackgroundGroupResponseDto {
  @ApiProperty({ enum: BACKGROUND_TYPES })
  type: string

  @ApiProperty()
  total: number

  @ApiProperty()
  active: number

  @ApiProperty({ type: [BackgroundResponseDto] })
  items: BackgroundResponseDto[]
}

export class BackgroundSummaryResponseDto {
  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty()
  total: number

  @ApiProperty({ type: [BackgroundGroupResponseDto] })
  groups: BackgroundGroupResponseDto[]
}

export class BackgroundVersionResponseDto {
  @ApiProperty() version: number
  @ApiProperty({ enum: ['create', 'update', 'void'] }) changeType: string
  @ApiProperty() status: string
  @ApiPropertyOptional({ nullable: true }) notes: string | null
  @ApiPropertyOptional({ nullable: true }) voidReason: string | null
  @ApiProperty({ format: 'uuid' }) changedBy: string
  @ApiProperty() changedAt: Date
}
