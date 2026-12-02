import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator'
import { TRIAGE_LEVELS, TriageLevel } from '../../constants/emergency.constants'

/** Clasificación de triage (Resolución 5596 de 2015) con signos vitales. */
export class CreateTriageRequestDto {
  @ApiProperty({ enum: TRIAGE_LEVELS, description: '1 = I (inmediato) … 5 = V' })
  @IsIn(TRIAGE_LEVELS)
  level: TriageLevel

  @ApiPropertyOptional({ description: 'Hora de clasificación (por defecto, ahora)' })
  @IsOptional()
  @IsDateString()
  classifiedAt?: string

  @ApiPropertyOptional({ minimum: 40, maximum: 300, description: 'PA sistólica (mmHg)' })
  @IsOptional()
  @IsInt()
  @Min(40)
  @Max(300)
  systolic?: number

  @ApiPropertyOptional({ minimum: 20, maximum: 200, description: 'PA diastólica (mmHg)' })
  @IsOptional()
  @IsInt()
  @Min(20)
  @Max(200)
  diastolic?: number

  @ApiPropertyOptional({ minimum: 20, maximum: 250, description: 'Frecuencia cardiaca (lpm)' })
  @IsOptional()
  @IsInt()
  @Min(20)
  @Max(250)
  heartRate?: number

  @ApiPropertyOptional({ minimum: 4, maximum: 80, description: 'Frecuencia respiratoria (rpm)' })
  @IsOptional()
  @IsInt()
  @Min(4)
  @Max(80)
  respiratoryRate?: number

  @ApiPropertyOptional({ minimum: 30, maximum: 45, description: 'Temperatura (°C)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(30)
  @Max(45)
  temperature?: number

  @ApiPropertyOptional({ minimum: 50, maximum: 100, description: 'Saturación de oxígeno (%)' })
  @IsOptional()
  @IsInt()
  @Min(50)
  @Max(100)
  oxygenSaturation?: number

  @ApiPropertyOptional({ minimum: 3, maximum: 15, description: 'Escala de Glasgow' })
  @IsOptional()
  @IsInt()
  @Min(3)
  @Max(15)
  glasgow?: number

  @ApiPropertyOptional({ minimum: 0, maximum: 10, description: 'Dolor (EVA 0-10)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10)
  painScore?: number

  @ApiPropertyOptional({ maxLength: 2000, description: 'Hallazgos y justificación de la clasificación' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string
}
