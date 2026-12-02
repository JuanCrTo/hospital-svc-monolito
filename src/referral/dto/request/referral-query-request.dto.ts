import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsDateString, IsIn, IsOptional, IsUUID } from 'class-validator'
import {
  REFERRAL_PRIORITIES,
  REFERRAL_STATUSES,
  REFERRAL_TYPES,
  ReferralPriority,
  ReferralStatus,
  ReferralType
} from '../../constants/referral.constants'

export class PortalReferralQueryRequestDto {
  @ApiPropertyOptional({ enum: REFERRAL_STATUSES })
  @IsOptional()
  @IsIn(REFERRAL_STATUSES)
  status?: ReferralStatus
}

export class ReferralQueryRequestDto extends PortalReferralQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  patientId?: string

  @ApiPropertyOptional({ enum: REFERRAL_PRIORITIES })
  @IsOptional()
  @IsIn(REFERRAL_PRIORITIES)
  priority?: ReferralPriority

  @ApiPropertyOptional({ enum: REFERRAL_TYPES })
  @IsOptional()
  @IsIn(REFERRAL_TYPES)
  type?: ReferralType

  @ApiPropertyOptional({ example: '2026-01-01', description: 'Creadas desde (inclusive)' })
  @IsOptional()
  @IsDateString()
  from?: string

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Creadas hasta (inclusive)' })
  @IsOptional()
  @IsDateString()
  to?: string
}
