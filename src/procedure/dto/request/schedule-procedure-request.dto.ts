import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsISO8601, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'

export class ScheduleProcedureRequestDto {
  @ApiProperty({ example: '2026-11-20T14:00:00-05:00' })
  @IsISO8601()
  scheduledAt: string

  @ApiPropertyOptional({ example: 'Sala de procedimientos 2' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string

  @ApiProperty({ format: 'uuid', description: 'Profesional responsable (miembro activo asignado a la sede)' })
  @IsUUID()
  responsibleProfessionalId: string
}
