import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsIn, IsISO8601, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'
import { PROCEDURE_ANESTHESIA_TYPES, ProcedureAnesthesiaType } from '../../constants/procedure.constants'

export class StartProcedureRequestDto {
  @ApiPropertyOptional({ description: 'Inicio real; por defecto ahora' })
  @IsOptional()
  @IsISO8601()
  startedAt?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Profesional ejecutor; por defecto el responsable o el usuario actual' })
  @IsOptional()
  @IsUUID()
  performedBy?: string
}

export class CompleteProcedureRequestDto {
  @ApiPropertyOptional({ description: 'Fin real; por defecto ahora' })
  @IsOptional()
  @IsISO8601()
  endedAt?: string

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  assistants?: string

  @ApiProperty({ enum: PROCEDURE_ANESTHESIA_TYPES })
  @IsIn(PROCEDURE_ANESTHESIA_TYPES)
  anesthesiaType: ProcedureAnesthesiaType

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(8000)
  technique: string

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(8000)
  findings: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  complications?: string

  @ApiProperty({ description: 'Se enviaron muestras a patología' })
  @IsBoolean()
  pathologySamplesSent: boolean
}

export class ProcedureReasonRequestDto {
  @ApiProperty({ maxLength: 500 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string
}

export class CreateProcedureAddendumRequestDto {
  @ApiProperty({ maxLength: 8000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(8000)
  content: string
}
