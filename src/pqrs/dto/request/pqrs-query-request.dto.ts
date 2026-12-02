import { ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsBoolean, IsIn, IsOptional, IsUUID } from 'class-validator'
import { PQRS_STATUSES, PQRS_TYPES, PqrsStatus, PqrsType } from '../../constants/pqrs.constants'

export class PqrsQueryRequestDto {
  @ApiPropertyOptional({ enum: PQRS_STATUSES })
  @IsOptional()
  @IsIn(PQRS_STATUSES)
  status?: PqrsStatus

  @ApiPropertyOptional({ enum: PQRS_TYPES })
  @IsOptional()
  @IsIn(PQRS_TYPES)
  type?: PqrsType
}

export class StaffPqrsQueryRequestDto extends PqrsQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  patientId?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  assignedTo?: string

  @ApiPropertyOptional({ example: true, description: 'Solo PQRS abiertas con término vencido' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  overdueOnly?: boolean
}
