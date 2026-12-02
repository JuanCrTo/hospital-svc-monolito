import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsInt, IsISO8601, IsOptional, IsUUID, Max, Min } from 'class-validator'

export class RescheduleAppointmentRequestDto {
  @ApiProperty({ example: '2026-10-27T14:00:00.000Z' })
  @IsISO8601()
  startsAt: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Consultorio; si se omite, el de la agenda o el actual de la cita' })
  @IsOptional()
  @IsUUID()
  roomId?: string

  @ApiPropertyOptional({ example: 30, description: 'Múltiplo del cupo; por defecto, la duración actual' })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(240)
  durationMinutes?: number
}
