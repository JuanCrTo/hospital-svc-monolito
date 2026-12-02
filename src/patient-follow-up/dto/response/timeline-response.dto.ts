import { ApiProperty } from '@nestjs/swagger'
import { TIMELINE_EVENT_TYPES } from '../../constants/timeline.constants'

export class TimelineEventResponseDto {
  @ApiProperty({ enum: TIMELINE_EVENT_TYPES })
  type: string

  @ApiProperty()
  occurredAt: Date

  @ApiProperty()
  title: string

  @ApiProperty({ nullable: true })
  summary: string | null

  @ApiProperty({ nullable: true })
  status: string | null

  @ApiProperty({ format: 'uuid', description: 'Id del recurso origen' })
  resourceId: string

  @ApiProperty({ format: 'uuid', nullable: true })
  facilityId: string | null

  @ApiProperty({ format: 'uuid', nullable: true })
  encounterId: string | null
}

export class PatientTimelineResponseDto {
  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ nullable: true })
  from: Date | null

  @ApiProperty({ nullable: true })
  to: Date | null

  @ApiProperty({ enum: TIMELINE_EVENT_TYPES, isArray: true })
  types: string[]

  @ApiProperty({ description: 'true si se alcanzó el límite y hay más eventos' })
  truncated: boolean

  @ApiProperty({ type: [TimelineEventResponseDto] })
  events: TimelineEventResponseDto[]
}
