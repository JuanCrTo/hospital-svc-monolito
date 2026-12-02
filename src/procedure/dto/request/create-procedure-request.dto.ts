import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator'
import {
  PROCEDURE_LATERALITIES,
  PROCEDURE_PRIORITIES,
  PROCEDURE_TYPES,
  ProcedureLaterality,
  ProcedurePriority,
  ProcedureType
} from '../../constants/procedure.constants'

export class CreateProcedureRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Encuentro abierto desde el que se solicita' })
  @IsUUID()
  encounterId: string

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  patientId: string

  @ApiProperty({ example: '861101', description: 'Código CUPS' })
  @IsString()
  @Matches(/^[A-Za-z0-9.-]{2,20}$/)
  cupsCode: string

  @ApiProperty({ example: 'Biopsia de piel' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string

  @ApiProperty({ enum: PROCEDURE_TYPES })
  @IsIn(PROCEDURE_TYPES)
  procedureType: ProcedureType

  @ApiPropertyOptional({ enum: PROCEDURE_LATERALITIES, default: 'no_aplica' })
  @IsOptional()
  @IsIn(PROCEDURE_LATERALITIES)
  laterality?: ProcedureLaterality

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  anatomicSite?: string

  @ApiPropertyOptional({ enum: PROCEDURE_PRIORITIES, default: 'rutinaria' })
  @IsOptional()
  @IsIn(PROCEDURE_PRIORITIES)
  priority?: ProcedurePriority

  @ApiProperty({ description: 'Indicación / justificación clínica' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  indication: string

  @ApiPropertyOptional({ example: 'L98.9', description: 'Diagnóstico CIE-10 asociado' })
  @IsOptional()
  @Matches(/^[A-Z][0-9]{2}(\.?[0-9A-Z]{1,4})?$/)
  diagnosisCode?: string

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  diagnosisDescription?: string

  @ApiPropertyOptional({ default: true, description: 'Exige consentimiento informado antes de iniciar' })
  @IsOptional()
  @IsBoolean()
  requiresConsent?: boolean
}
