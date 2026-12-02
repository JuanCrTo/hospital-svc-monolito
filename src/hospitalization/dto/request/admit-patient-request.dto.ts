import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional, IsUUID } from 'class-validator'
import { BED_ISOLATION_TYPES, BedIsolationType } from '../../constants/bed.constants'
export class AdmitPatientRequestDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') encounterId: string
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') bedId: string
  @ApiPropertyOptional({ enum: BED_ISOLATION_TYPES, description: 'Ingresa en aislamiento (la cama queda en estado isolation)' })
  @IsOptional()
  @IsIn(BED_ISOLATION_TYPES)
  isolationType?: BedIsolationType
}
