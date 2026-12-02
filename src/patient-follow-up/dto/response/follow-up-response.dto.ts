import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { FOLLOW_UP_CATEGORIES, FOLLOW_UP_PLAN_STATUSES, FOLLOW_UP_TASK_STATUSES, FOLLOW_UP_TASK_TYPES } from '../../constants/follow-up.constants'

export class FollowUpTaskResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  planId: string

  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ enum: FOLLOW_UP_TASK_TYPES })
  taskType: string

  @ApiProperty()
  title: string

  @ApiProperty({ nullable: true })
  description: string | null

  @ApiProperty({ example: '2026-12-15' })
  dueDate: string

  @ApiProperty({ format: 'uuid' })
  assignedTo: string

  @ApiProperty({ enum: FOLLOW_UP_TASK_STATUSES, description: "'vencida' se calcula: pendiente con fecha objetivo pasada" })
  status: string

  @ApiProperty({ nullable: true })
  result: string | null

  @ApiProperty({ nullable: true })
  completedAt: Date | null

  @ApiProperty({ format: 'uuid', nullable: true })
  completedBy: string | null

  @ApiPropertyOptional({ description: 'Título del plan (solo en listados de tareas)' })
  planTitle?: string

  @ApiProperty()
  createdAt: Date
}

export class FollowUpPlanResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ format: 'uuid', nullable: true })
  facilityId: string | null

  @ApiProperty({ format: 'uuid', nullable: true })
  encounterId: string | null

  @ApiProperty({ enum: FOLLOW_UP_CATEGORIES })
  category: string

  @ApiProperty()
  title: string

  @ApiProperty()
  goal: string

  @ApiProperty({ nullable: true, example: 'I10' })
  diagnosisCode: string | null

  @ApiProperty({ nullable: true })
  diagnosisDescription: string | null

  @ApiProperty({ format: 'uuid' })
  responsibleUserId: string

  @ApiProperty({ example: '2026-11-13' })
  startDate: string

  @ApiProperty({ nullable: true })
  expectedEndDate: string | null

  @ApiProperty({ enum: FOLLOW_UP_PLAN_STATUSES })
  status: string

  @ApiProperty({ nullable: true })
  statusReason: string | null

  @ApiProperty({ nullable: true })
  closedAt: Date | null

  @ApiProperty({ format: 'uuid' })
  createdBy: string

  @ApiProperty()
  createdAt: Date

  @ApiProperty()
  updatedAt: Date

  @ApiPropertyOptional({ type: [FollowUpTaskResponseDto] })
  tasks?: FollowUpTaskResponseDto[]
}

export class PortalFollowUpResponseDto {
  @ApiProperty({ type: [FollowUpPlanResponseDto], description: 'Planes activos o en pausa' })
  plans: FollowUpPlanResponseDto[]

  @ApiProperty({ type: [FollowUpTaskResponseDto], description: 'Próximas tareas pendientes (incluye vencidas)' })
  upcomingTasks: FollowUpTaskResponseDto[]
}
