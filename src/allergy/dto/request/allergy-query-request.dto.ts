import { ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsBoolean, IsIn, IsOptional } from 'class-validator'
import {
  ALLERGY_CATEGORIES,
  ALLERGY_CLINICAL_STATUSES,
  ALLERGY_VERIFICATION_STATUSES,
  AllergyCategory,
  AllergyClinicalStatus,
  AllergyVerificationStatus
} from '../../constants/allergy.constants'

export class AllergyQueryRequestDto {
  @ApiPropertyOptional({ enum: ALLERGY_CLINICAL_STATUSES })
  @IsOptional()
  @IsIn(ALLERGY_CLINICAL_STATUSES)
  clinicalStatus?: AllergyClinicalStatus

  @ApiPropertyOptional({ enum: ALLERGY_VERIFICATION_STATUSES })
  @IsOptional()
  @IsIn(ALLERGY_VERIFICATION_STATUSES)
  verificationStatus?: AllergyVerificationStatus

  @ApiPropertyOptional({ enum: ALLERGY_CATEGORIES })
  @IsOptional()
  @IsIn(ALLERGY_CATEGORIES)
  category?: AllergyCategory

  @ApiPropertyOptional({ default: false, description: 'Incluir registros marcados como error' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  includeEnteredInError?: boolean
}
