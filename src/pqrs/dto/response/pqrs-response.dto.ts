import { ApiProperty } from '@nestjs/swagger'
import { PQRS_AUTHOR_TYPES, PQRS_CHANNELS, PQRS_PRIORITIES, PQRS_STATUSES, PQRS_TYPES } from '../../constants/pqrs.constants'

export class PqrsMessageResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ enum: PQRS_AUTHOR_TYPES })
  authorType: string

  @ApiProperty()
  message: string

  @ApiProperty()
  createdAt: Date
}

export class PqrsResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ example: 'PQRS-2026-000001' })
  filedNumber: string

  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ format: 'uuid', nullable: true })
  facilityId: string | null

  @ApiProperty({ enum: PQRS_TYPES })
  type: string

  @ApiProperty({ enum: PQRS_CHANNELS })
  channel: string

  @ApiProperty()
  subject: string

  @ApiProperty()
  description: string

  @ApiProperty({ enum: PQRS_STATUSES })
  status: string

  @ApiProperty({ enum: PQRS_PRIORITIES })
  priority: string

  @ApiProperty({ example: '2026-12-04', description: 'Fecha límite de respuesta' })
  dueDate: string

  @ApiProperty({ example: false })
  isOverdue: boolean

  @ApiProperty({ nullable: true })
  response: string | null

  @ApiProperty({ nullable: true })
  respondedAt: Date | null

  @ApiProperty({ nullable: true })
  closedAt: Date | null

  @ApiProperty({ nullable: true, example: 5 })
  satisfactionRating: number | null

  @ApiProperty({ nullable: true })
  satisfactionComment: string | null

  @ApiProperty({ format: 'uuid', nullable: true, required: false, description: 'Solo visible para el personal' })
  assignedTo?: string | null

  @ApiProperty()
  createdAt: Date

  @ApiProperty()
  updatedAt: Date

  @ApiProperty({ type: [PqrsMessageResponseDto], required: false })
  messages?: PqrsMessageResponseDto[]
}
