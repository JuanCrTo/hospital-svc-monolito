import { ApiProperty } from '@nestjs/swagger'
import { IsBoolean } from 'class-validator'

export class UpdateEmailPreferenceRequestDto {
  @ApiProperty({ description: 'true: no recibir correos de resultados nuevos ni de citas', example: false })
  @IsBoolean()
  emailOptOut: boolean
}

export class EmailPreferenceResponseDto {
  @ApiProperty({ example: false })
  emailOptOut: boolean

  @ApiProperty({ nullable: true, example: '2026-11-22T12:00:00.000Z' })
  updatedAt: string | null
}
