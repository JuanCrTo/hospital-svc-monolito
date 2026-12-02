import { ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'
import { PAYER_STATUSES, PAYER_TYPES, PayerStatus, PayerType } from '../../constants/payer.constants'

export class PayerQueryRequestDto {
  @ApiPropertyOptional({ enum: PAYER_TYPES })
  @IsOptional()
  @IsIn(PAYER_TYPES)
  type?: PayerType

  @ApiPropertyOptional({ enum: PAYER_STATUSES })
  @IsOptional()
  @IsIn(PAYER_STATUSES)
  status?: PayerStatus

  @ApiPropertyOptional({ description: 'Busca por nombre, NIT o código' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string
}

export class AssignCoveragePayerRequestDto {
  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'null desvincula la cobertura' })
  @IsOptional()
  @IsUUID()
  payerId: string | null
}

export class LinkCoveragesQueryDto {
  @ApiPropertyOptional({ default: true, description: 'true solo sugiere; false aplica' })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? true : value === true || value === 'true'))
  @IsBoolean()
  dryRun: boolean = true
}
