import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsDateString, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'
import { ARRIVAL_MODES, ArrivalMode } from '../../constants/emergency.constants'

export class CreateEmergencyVisitRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Paciente existente del tenant' })
  @IsUUID()
  patientId: string

  @ApiPropertyOptional({ description: 'Hora de llegada (por defecto, ahora)', example: '2026-11-14T10:30:00-05:00' })
  @IsOptional()
  @IsDateString()
  arrivalAt?: string

  @ApiProperty({ enum: ARRIVAL_MODES })
  @IsIn(ARRIVAL_MODES)
  arrivalMode: ArrivalMode

  @ApiProperty({ maxLength: 1000, example: 'Dolor torácico de 2 horas de evolución' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  chiefComplaint: string

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  companionName?: string

  @ApiPropertyOptional({ maxLength: 60, example: 'Hija' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  companionRelationship?: string

  @ApiPropertyOptional({ maxLength: 30 })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  companionPhone?: string
}
