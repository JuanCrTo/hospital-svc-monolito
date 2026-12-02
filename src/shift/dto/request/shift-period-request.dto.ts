import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsOptional, IsUUID, Matches } from 'class-validator'

const DATE = /^\d{4}-\d{2}-\d{2}$/

export class CreateShiftPeriodRequestDto {
  @ApiProperty({ example: '2026-12-01' })
  @Matches(DATE)
  periodStart: string

  @ApiProperty({ example: '2026-12-31', description: 'Máximo 62 días' })
  @Matches(DATE)
  periodEnd: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Si se omite, el periodo cubre toda la sede' })
  @IsOptional()
  @IsUUID()
  departmentId?: string
}
