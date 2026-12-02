import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator'
import { BED_ISOLATION_TYPES, BED_STATUSES, BedIsolationType, BedStatus } from '../../constants/bed.constants'

export class UpdateBedStatusRequestDto {
  @ApiProperty({
    enum: BED_STATUSES,
    description:
      'Manual: available↔maintenance, cleaning→available|maintenance, occupied↔isolation. Ocupar/liberar solo por admisión, traslado o egreso.'
  })
  @IsIn(BED_STATUSES)
  status: BedStatus

  @ApiPropertyOptional({ enum: BED_ISOLATION_TYPES, description: 'Obligatorio cuando status = isolation' })
  @IsOptional()
  @IsIn(BED_ISOLATION_TYPES)
  isolationType?: BedIsolationType

  @ApiPropertyOptional({ maxLength: 300, example: 'Aseo terminal completado' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string
}
