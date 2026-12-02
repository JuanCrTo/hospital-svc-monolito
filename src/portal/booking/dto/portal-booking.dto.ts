import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsDateString, IsISO8601, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'

export class BookingSearchQueryDto {
  @ApiProperty({ format: 'uuid', description: 'Especialidad buscada' })
  @IsUUID()
  specialtyId: string

  @ApiPropertyOptional({ format: 'uuid', description: '`providerId` del profesional; si se omite, «el primero disponible»' })
  @IsOptional()
  @IsUUID()
  providerId?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Sede; si se omite, cualquiera' })
  @IsOptional()
  @IsUUID()
  facilityId?: string

  @ApiPropertyOptional({ example: '2026-11-24', description: 'Fecha inicial (YYYY-MM-DD). Por defecto hoy' })
  @IsOptional()
  @IsDateString({ strict: true })
  from?: string

  @ApiPropertyOptional({ example: '2026-12-07', description: 'Fecha final (YYYY-MM-DD). Máximo 31 días' })
  @IsOptional()
  @IsDateString({ strict: true })
  to?: string
}

export class BookingOptionsQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  specialtyId: string
}

export class SelfBookRequestDto {
  @ApiProperty({ format: 'uuid', description: '`providerId` del cupo elegido' })
  @IsUUID()
  providerId: string

  @ApiProperty({ format: 'uuid', description: 'Sede del cupo elegido' })
  @IsUUID()
  facilityId: string

  @ApiProperty({ format: 'uuid', description: 'Especialidad elegida (el profesional debe tenerla)' })
  @IsUUID()
  specialtyId: string

  @ApiProperty({ example: '2026-11-24T13:00:00.000Z', description: '`startsAt` del cupo elegido' })
  @IsISO8601()
  startsAt: string

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string
}

export class BookingPolicyDto {
  @ApiProperty({ example: 120 })
  minLeadMinutes: number

  @ApiProperty({ example: 60 })
  maxLeadDays: number

  @ApiProperty({ example: 5 })
  maxUpcoming: number

  @ApiProperty({ example: 1, description: 'Citas futuras agendadas que ya tiene el paciente' })
  upcoming: number
}

export class BookingProviderDto {
  @ApiProperty({ format: 'uuid' })
  providerId: string

  @ApiProperty({ format: 'uuid' })
  profileId: string

  @ApiProperty()
  displayName: string

  @ApiProperty()
  professionalTitle: string

  @ApiProperty({ type: 'array', items: { type: 'object' } })
  facilities: Array<{ id: string; name: string }>
}

export class BookingOptionsResponseDto {
  @ApiProperty({ type: BookingPolicyDto })
  policy: BookingPolicyDto

  @ApiProperty({ type: [BookingProviderDto] })
  providers: BookingProviderDto[]
}

export class BookingSlotDto {
  @ApiProperty({ format: 'uuid' })
  providerId: string

  @ApiProperty()
  providerName: string

  @ApiProperty({ format: 'uuid' })
  scheduleId: string

  @ApiProperty({ format: 'uuid' })
  facilityId: string

  @ApiProperty()
  facilityName: string

  @ApiProperty()
  timezone: string

  @ApiProperty()
  startsAt: Date

  @ApiProperty()
  endsAt: Date

  @ApiProperty()
  durationMinutes: number
}

export class BookingSearchResponseDto {
  @ApiProperty()
  from: string

  @ApiProperty()
  to: string

  @ApiProperty({ type: [BookingSlotDto] })
  slots: BookingSlotDto[]
}
