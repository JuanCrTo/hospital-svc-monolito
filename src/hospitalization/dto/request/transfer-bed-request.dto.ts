import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'
import { BED_ISOLATION_TYPES, BedIsolationType } from '../../constants/bed.constants'
export class TransferBedRequestDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') bedId: string
  @ApiPropertyOptional({ enum: BED_ISOLATION_TYPES, description: 'Aislamiento en la cama destino; si se omite se conserva el de la cama de origen' })
  @IsOptional()
  @IsIn(BED_ISOLATION_TYPES)
  isolationType?: BedIsolationType
  @ApiPropertyOptional({ maxLength: 300 }) @IsOptional() @IsString() @MaxLength(300) reason?: string
}
