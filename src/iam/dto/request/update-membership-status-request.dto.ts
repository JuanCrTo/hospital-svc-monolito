import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator'

export class UpdateMembershipStatusRequestDto {
  @ApiProperty({ enum: ['active', 'suspended', 'revoked'], example: 'suspended' })
  @IsIn(['active', 'suspended', 'revoked'])
  status: 'active' | 'suspended' | 'revoked'

  @ApiPropertyOptional({ example: 'Licencia por 30 días', description: 'Motivo del cambio; queda en la bitácora de auditoría' })
  @IsOptional()
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  reason?: string
}
