import { ApiProperty, ApiPropertyOptional, PartialType, OmitType } from '@nestjs/swagger'
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator'
import { REFERRAL_PRIORITIES, REFERRAL_TYPES, ReferralPriority, ReferralType } from '../../constants/referral.constants'

export class CreateReferralRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Encuentro clínico de origen' })
  @IsUUID()
  encounterId: string

  @ApiProperty({ enum: REFERRAL_TYPES })
  @IsIn(REFERRAL_TYPES)
  type: ReferralType

  @ApiPropertyOptional({ enum: REFERRAL_PRIORITIES, default: 'rutinaria' })
  @IsOptional()
  @IsIn(REFERRAL_PRIORITIES)
  priority?: ReferralPriority

  @ApiProperty({ maxLength: 1000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(20000)
  clinicalSummary: string

  @ApiProperty({ example: 'I10X', description: 'Diagnóstico principal CIE-10' })
  @Matches(/^[A-Z][0-9]{2}[0-9A-Z]{0,2}$/, { message: 'diagnosisCode must be a valid ICD-10 code' })
  diagnosisCode: string

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  diagnosisDescription?: string

  @ApiProperty({ maxLength: 200, example: 'Consulta de cardiología' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  requestedService: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Interna: especialidad destino' })
  @IsOptional()
  @IsUUID()
  targetSpecialtyId?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Interna: sede destino del mismo tenant' })
  @IsOptional()
  @IsUUID()
  targetFacilityId?: string

  @ApiPropertyOptional({ maxLength: 200, description: 'Externa: IPS destino' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  externalInstitutionName?: string

  @ApiPropertyOptional({ maxLength: 20, description: 'Externa: código de habilitación REPS' })
  @IsOptional()
  @Matches(/^[0-9A-Za-z-]{1,20}$/)
  externalRepsCode?: string

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  externalCity?: string
}

/** Edición de un borrador (no permite cambiar el encuentro). */
export class UpdateReferralRequestDto extends PartialType(OmitType(CreateReferralRequestDto, ['encounterId'] as const)) {}
