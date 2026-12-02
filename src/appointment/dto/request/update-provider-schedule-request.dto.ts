import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional, IsUUID, ValidateIf } from 'class-validator'

export class UpdateProviderScheduleRequestDto {
  @ApiPropertyOptional({ enum: ['active', 'inactive'] })
  @IsOptional()
  @IsIn(['active', 'inactive'])
  status?: 'active' | 'inactive'

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Consultorio de la agenda; null lo desasigna' })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsUUID()
  roomId?: string | null
}
