import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator'
import { PQRS_PRIORITIES, PqrsPriority } from '../../constants/pqrs.constants'

export class AddPqrsMessageRequestDto {
  @ApiProperty({ example: 'Adjunto información adicional sobre el caso…', maxLength: 4000 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(4000)
  message: string
}

export class AssignPqrsRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Usuario responsable del trámite' })
  @IsUUID()
  assigneeUserId: string

  @ApiPropertyOptional({ enum: PQRS_PRIORITIES })
  @IsOptional()
  @IsIn(PQRS_PRIORITIES)
  priority?: PqrsPriority
}

export class RespondPqrsRequestDto {
  @ApiProperty({ example: 'Lamentamos lo ocurrido. Hemos reforzado el personal de triage…', maxLength: 10000 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(10000)
  response: string
}

export class RatePqrsRequestDto {
  @ApiProperty({ example: 4, minimum: 1, maximum: 5 })
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number

  @ApiPropertyOptional({ example: 'Respuesta oportuna', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string
}

export class WithdrawPqrsRequestDto {
  @ApiPropertyOptional({ example: 'El inconveniente ya fue resuelto', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string
}
