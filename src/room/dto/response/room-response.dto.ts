import { ApiProperty } from '@nestjs/swagger'
import { ROOM_STATUSES, ROOM_TYPES } from '../../constants/room.constants'

export class RoomResponseDto {
  @ApiProperty({ format: 'uuid' }) id: string
  @ApiProperty({ format: 'uuid' }) facilityId: string
  @ApiProperty({ format: 'uuid', nullable: true }) departmentId: string | null
  @ApiProperty() code: string
  @ApiProperty() name: string
  @ApiProperty({ enum: ROOM_TYPES }) roomType: string
  @ApiProperty({ nullable: true }) floor: string | null
  @ApiProperty({ nullable: true }) location: string | null
  @ApiProperty() capacity: number
  @ApiProperty({ type: [String] }) equipment: string[]
  @ApiProperty() isAccessible: boolean
  @ApiProperty({ nullable: true }) accessibilityNotes: string | null
  @ApiProperty({ enum: ROOM_STATUSES }) status: string
  @ApiProperty({ nullable: true }) statusReason: string | null
  @ApiProperty({ nullable: true }) statusUntil: Date | null
  @ApiProperty() statusChangedAt: Date
  @ApiProperty() createdAt: Date
  @ApiProperty() updatedAt: Date
}

export class RoomScheduleItemDto {
  @ApiProperty({ format: 'uuid' }) id: string
  @ApiProperty({ format: 'uuid' }) providerId: string
  @ApiProperty() weekday: number
  @ApiProperty() startTime: string
  @ApiProperty() endTime: string
  @ApiProperty() slotMinutes: number
}

export class RoomUpcomingAppointmentDto {
  @ApiProperty({ format: 'uuid' }) id: string
  @ApiProperty({ format: 'uuid' }) providerId: string
  @ApiProperty() status: string
  @ApiProperty() startsAt: Date
  @ApiProperty() endsAt: Date
}

export class RoomDetailResponseDto extends RoomResponseDto {
  @ApiProperty({ type: [RoomScheduleItemDto], description: 'Agendas activas que usan el consultorio' }) schedules: RoomScheduleItemDto[]
  @ApiProperty({ type: [RoomUpcomingAppointmentDto], description: 'Próximas citas activas (máx. 20)' }) upcomingAppointments: RoomUpcomingAppointmentDto[]
}

export class RoomStatusHistoryResponseDto {
  @ApiProperty({ format: 'uuid' }) id: string
  @ApiProperty({ nullable: true }) fromStatus: string | null
  @ApiProperty() toStatus: string
  @ApiProperty({ nullable: true }) reason: string | null
  @ApiProperty({ nullable: true }) validUntil: Date | null
  @ApiProperty({ format: 'uuid', nullable: true }) changedBy: string | null
  @ApiProperty() changedAt: Date
}
