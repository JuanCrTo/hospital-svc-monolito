import { ApiProperty } from '@nestjs/swagger'

export class AvailableSlotResponseDto {
  @ApiProperty({ format: 'uuid' })
  scheduleId: string

  @ApiProperty({ format: 'uuid' })
  facilityId: string

  @ApiProperty({ example: 'Sede Norte' })
  facilityName: string

  @ApiProperty({ example: 'America/Bogota', description: 'Zona horaria IANA de la sede: con ella se muestran las horas' })
  timezone: string

  @ApiProperty({ example: '2026-11-17T13:00:00.000Z' })
  startsAt: Date

  @ApiProperty({ example: '2026-11-17T13:30:00.000Z' })
  endsAt: Date

  @ApiProperty({ example: 30 })
  durationMinutes: number
}

export class ProviderAvailabilityResponseDto {
  @ApiProperty({ format: 'uuid' })
  providerId: string

  @ApiProperty({ example: '2026-11-14' })
  from: string

  @ApiProperty({ example: '2026-11-28' })
  to: string

  @ApiProperty({ type: [AvailableSlotResponseDto] })
  slots: AvailableSlotResponseDto[]
}
