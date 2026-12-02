import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator'
import { SPECIALTY_STATUSES, SpecialtyStatus } from '../../constants/directory.constants'

export class CreateSpecialtyRequestDto {
  @ApiProperty({ example: 'CARDIO', maxLength: 40, description: 'Código interno único por tenant' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: 'code may only contain letters, numbers, "_" and "-"' })
  code: string

  @ApiProperty({ example: 'Cardiología', maxLength: 160 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(160)
  name: string

  @ApiPropertyOptional({ example: 'Diagnóstico y tratamiento de enfermedades del corazón', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string

  @ApiPropertyOptional({ enum: SPECIALTY_STATUSES, default: 'active' })
  @IsOptional()
  @IsIn(SPECIALTY_STATUSES)
  status?: SpecialtyStatus
}
