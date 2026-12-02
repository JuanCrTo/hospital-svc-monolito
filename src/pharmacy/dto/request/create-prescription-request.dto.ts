import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested
} from 'class-validator'
import { Type } from 'class-transformer'
import { ADMINISTRATION_ROUTES, AdministrationRoute } from '../../constants/dosing.constants'

export class CreatePrescriptionLineRequestDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') medicationId: string
  @ApiProperty({ example: 500, description: 'Dosis por toma' }) @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) doseAmount: number
  @ApiProperty({ example: 'mg', description: 'Debe coincidir con la unidad del medicamento si este tiene dosis máxima' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  doseUnit: string
  @ApiProperty({ enum: ADMINISTRATION_ROUTES }) @IsIn(ADMINISTRATION_ROUTES) route: AdministrationRoute
  @ApiProperty({ example: 8, description: 'Intervalo entre tomas en horas (0.25–168)' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.25)
  @Max(168)
  frequencyHours: number
  @ApiProperty({ example: 7, description: 'Duración del tratamiento en días (1–365)' }) @IsInt() @Min(1) @Max(365) durationDays: number
  @ApiProperty({ description: 'Unidades a dispensar' }) @IsInt() @Min(1) quantity: number
  @ApiPropertyOptional({ description: 'Texto libre opcional; si se omite se genera a partir de la dosis estructurada' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  dosage?: string
  @ApiPropertyOptional({ description: 'Texto libre opcional; si se omite se genera a partir del intervalo' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  frequency?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) instructions?: string
}

export class CreatePrescriptionRequestDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') encounterId: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) instructions?: string
  @ApiProperty({ type: [CreatePrescriptionLineRequestDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreatePrescriptionLineRequestDto)
  lines: CreatePrescriptionLineRequestDto[]
  @ApiPropertyOptional({
    description: 'Justificación clínica para prescribir pese a una alergia registrada (mín. 20 caracteres). Sin ella, el conflicto se rechaza (409).'
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  allergyOverrideReason?: string
  @ApiPropertyOptional({ description: 'Justificación para superar la dosis máxima diaria del medicamento (mín. 20 caracteres)' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  doseOverrideReason?: string
  @ApiPropertyOptional({
    description: 'Justificación para prescribir un principio activo que el paciente ya tiene en otra fórmula activa (mín. 20 caracteres)'
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  duplicateTherapyReason?: string
}
