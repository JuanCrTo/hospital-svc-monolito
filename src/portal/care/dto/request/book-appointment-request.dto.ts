import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsInt, IsISO8601, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator'

export class BookAppointmentRequestDto {
  @ApiProperty({ format: 'uuid', description: '`providerId` devuelto por el directorio de médicos' })
  @IsUUID()
  providerId: string

  @ApiProperty({ format: 'uuid', description: 'Sede del cupo elegido' })
  @IsUUID()
  facilityId: string

  @ApiProperty({ example: '2026-11-17T13:00:00.000Z', description: '`startsAt` del cupo disponible' })
  @IsISO8601()
  startsAt: string

  @ApiPropertyOptional({ example: 30, default: 30, description: '`durationMinutes` del cupo disponible' })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(240)
  durationMinutes?: number

  @ApiPropertyOptional({ example: 'Control de presión arterial', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string
}
