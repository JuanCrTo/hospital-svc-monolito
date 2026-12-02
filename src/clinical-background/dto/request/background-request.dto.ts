import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested
} from 'class-validator'
import {
  BACKGROUND_RELATIONSHIPS,
  BACKGROUND_STATUSES,
  BACKGROUND_TYPES,
  BackgroundRelationship,
  BackgroundStatus,
  BackgroundType,
  TOXIC_SUBSTANCES,
  ToxicSubstance
} from '../../constants/clinical-background.constants'

/** Datos gineco-obstétricos (G-P-A-C, FUM, etc.). */
export class ObstetricDataRequestDto {
  @ApiPropertyOptional({ minimum: 0, maximum: 30, description: 'Gestaciones (G)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  gravidity?: number

  @ApiPropertyOptional({ minimum: 0, maximum: 30, description: 'Partos (P)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  parity?: number

  @ApiPropertyOptional({ minimum: 0, maximum: 30, description: 'Abortos (A)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  abortions?: number

  @ApiPropertyOptional({ minimum: 0, maximum: 30, description: 'Cesáreas (C)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  cesareans?: number

  @ApiPropertyOptional({ minimum: 0, maximum: 30, description: 'Embarazos ectópicos' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  ectopic?: number

  @ApiPropertyOptional({ minimum: 0, maximum: 30, description: 'Hijos vivos' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  livingChildren?: number

  @ApiPropertyOptional({ minimum: 5, maximum: 25, description: 'Edad de la menarquia' })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(25)
  menarcheAge?: number

  @ApiPropertyOptional({ example: '2026-10-20', description: 'Fecha de última menstruación (FUM)' })
  @IsOptional()
  @IsDateString()
  lastMenstrualPeriod?: string

  @ApiPropertyOptional({ minimum: 20, maximum: 70, description: 'Edad de la menopausia' })
  @IsOptional()
  @IsInt()
  @Min(20)
  @Max(70)
  menopauseAge?: number

  @ApiPropertyOptional({ maxLength: 100, example: 'DIU' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  contraceptiveMethod?: string
}

export class CreateBackgroundRequestDto {
  @ApiProperty({ enum: BACKGROUND_TYPES, example: 'patologico' })
  @IsIn(BACKGROUND_TYPES)
  type: BackgroundType

  @ApiProperty({ example: 'Hipertensión arterial esencial', maxLength: 2000 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(2000)
  description: string

  @ApiPropertyOptional({ example: 'I10X', description: 'Código CIE-10' })
  @IsOptional()
  @Matches(/^[A-Z][0-9]{2}[0-9A-Z]{0,2}$/, { message: 'cie10Code must be a valid ICD-10 code' })
  cie10Code?: string

  @ApiPropertyOptional({ example: '2018-05-01' })
  @IsOptional()
  @IsDateString()
  onsetDate?: string

  @ApiPropertyOptional({ minimum: 0, maximum: 130, description: 'Edad de inicio en años' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(130)
  onsetAge?: number

  @ApiPropertyOptional({ enum: BACKGROUND_STATUSES, default: 'activo' })
  @IsOptional()
  @IsIn(BACKGROUND_STATUSES)
  status?: BackgroundStatus

  @ApiPropertyOptional({ enum: BACKGROUND_RELATIONSHIPS, description: 'Obligatorio solo para antecedentes familiares' })
  @IsOptional()
  @IsIn(BACKGROUND_RELATIONSHIPS)
  relationship?: BackgroundRelationship

  @ApiPropertyOptional({ enum: TOXIC_SUBSTANCES, description: 'Obligatorio solo para antecedentes tóxicos' })
  @IsOptional()
  @IsIn(TOXIC_SUBSTANCES)
  substance?: ToxicSubstance

  @ApiPropertyOptional({ example: 'Diario', maxLength: 100, description: 'Frecuencia de consumo (tóxicos)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  frequency?: string

  @ApiPropertyOptional({ example: '10 cigarrillos/día', maxLength: 100, description: 'Cantidad (tóxicos)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  quantity?: string

  @ApiPropertyOptional({ type: ObstetricDataRequestDto, description: 'Solo para antecedentes gineco-obstétricos' })
  @IsOptional()
  @ValidateNested()
  @Type(() => ObstetricDataRequestDto)
  obstetricData?: ObstetricDataRequestDto

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Encuentro desde el que se registra' })
  @IsOptional()
  @IsUUID()
  encounterId?: string
}

/** Solo estado y notas son modificables; lo esencial del registro es inmutable. */
export class UpdateBackgroundRequestDto {
  @ApiPropertyOptional({ enum: BACKGROUND_STATUSES })
  @IsOptional()
  @IsIn(BACKGROUND_STATUSES)
  status?: BackgroundStatus

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string

  @ApiPropertyOptional({
    example: 3,
    description: 'Versión que el cliente editó; si ya cambió, responde 409 (evita pisar la edición de otro profesional)'
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number
}

export class VoidBackgroundRequestDto {
  @ApiProperty({ example: 'Registrado por error en paciente equivocado', minLength: 5, maxLength: 500 })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason: string
}

export class BackgroundQueryRequestDto {
  @ApiPropertyOptional({ enum: BACKGROUND_TYPES })
  @IsOptional()
  @IsIn(BACKGROUND_TYPES)
  type?: BackgroundType

  @ApiPropertyOptional({ enum: BACKGROUND_STATUSES })
  @IsOptional()
  @IsIn(BACKGROUND_STATUSES)
  status?: BackgroundStatus

  @ApiPropertyOptional({ default: false, description: 'Incluir antecedentes anulados' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  includeVoided?: boolean
}
