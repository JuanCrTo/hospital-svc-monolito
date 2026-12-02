import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsOptional } from 'class-validator'
import { IsUuidLike } from 'src/decorators/validation/is-uuid-like.decorator'

export class SelectContextRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUuidLike()
  tenantId: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUuidLike()
  facilityId?: string
}
