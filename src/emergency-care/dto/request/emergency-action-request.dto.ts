import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsDateString, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'
import { EMERGENCY_DISPOSITIONS, EmergencyDisposition } from '../../constants/emergency.constants'

export class StartAttentionRequestDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Encuentro clínico existente del mismo paciente y sede' })
  @IsOptional()
  @IsUUID()
  encounterId?: string

  @ApiPropertyOptional({ description: 'Hora de inicio de la atención (por defecto, ahora)' })
  @IsOptional()
  @IsDateString()
  startedAt?: string
}

export class DispositionRequestDto {
  @ApiProperty({ enum: EMERGENCY_DISPOSITIONS, description: '"observacion" pasa la visita a observación sin egresarla' })
  @IsIn(EMERGENCY_DISPOSITIONS)
  disposition: EmergencyDisposition

  @ApiPropertyOptional({ description: 'Hora de la disposición (por defecto, ahora)' })
  @IsOptional()
  @IsDateString()
  dispositionAt?: string

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Obligatorio si disposition = "hospitalizacion": admisión activa del mismo paciente en esta sede (POST /hospitalization/admissions)'
  })
  @IsOptional()
  @IsUUID('4')
  admissionId?: string
}

export class CancelVisitRequestDto {
  @ApiProperty({ maxLength: 500, example: 'Registro duplicado' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string
}
