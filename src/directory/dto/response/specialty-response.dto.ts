import { ApiProperty } from '@nestjs/swagger'
import { SPECIALTY_STATUSES } from '../../constants/directory.constants'

export class SpecialtyResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ example: 'CARDIO' })
  code: string

  @ApiProperty({ example: 'Cardiología' })
  name: string

  @ApiProperty({ nullable: true })
  description: string | null

  @ApiProperty({ enum: SPECIALTY_STATUSES })
  status: string

  @ApiProperty()
  createdAt: Date

  @ApiProperty()
  updatedAt: Date
}

export class SpecialtySummaryDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ example: 'CARDIO' })
  code: string

  @ApiProperty({ example: 'Cardiología' })
  name: string
}
