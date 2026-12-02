import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator'
import { PQRS_CHANNELS, PQRS_PRIORITIES, PQRS_TYPES, PqrsChannel, PqrsPriority, PqrsType } from '../../constants/pqrs.constants'

/** Radicación de PQRS por el paciente desde el portal. */
export class CreatePqrsRequestDto {
  @ApiProperty({ enum: PQRS_TYPES, example: 'queja' })
  @IsIn(PQRS_TYPES)
  type: PqrsType

  @ApiProperty({ example: 'Demora en la atención de urgencias', maxLength: 200 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  subject: string

  @ApiProperty({ example: 'El día 10 de noviembre esperé más de 4 horas para ser atendido…', minLength: 10, maxLength: 5000 })
  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  description: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Sede relacionada con la PQRS' })
  @IsOptional()
  @IsUUID()
  facilityId?: string
}

/** Radicación por el personal (ventanilla, teléfono o correo) en nombre del paciente. */
export class StaffCreatePqrsRequestDto extends CreatePqrsRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  patientId: string

  @ApiProperty({ enum: PQRS_CHANNELS, example: 'presencial' })
  @IsIn(PQRS_CHANNELS)
  channel: PqrsChannel

  @ApiPropertyOptional({ enum: PQRS_PRIORITIES, default: 'normal' })
  @IsOptional()
  @IsIn(PQRS_PRIORITIES)
  priority?: PqrsPriority
}
