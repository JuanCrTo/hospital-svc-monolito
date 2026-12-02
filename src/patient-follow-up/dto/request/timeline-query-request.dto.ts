import { ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import { ArrayUnique, IsArray, IsDateString, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator'
import { TIMELINE_EVENT_TYPES, TIMELINE_MAX_LIMIT, TimelineEventType } from '../../constants/timeline.constants'

export class TimelineQueryRequestDto {
  @ApiPropertyOptional({ example: '2026-01-01', description: 'Desde (fecha o fecha-hora ISO)' })
  @IsOptional()
  @IsDateString()
  from?: string

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59Z', description: 'Hasta (fecha o fecha-hora ISO)' })
  @IsOptional()
  @IsDateString()
  to?: string

  @ApiPropertyOptional({
    enum: TIMELINE_EVENT_TYPES,
    isArray: true,
    description: 'Tipos separados por coma (por defecto, todos)',
    example: 'appointment,diagnosis'
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    (Array.isArray(value) ? value : String(value).split(',')).map(item => String(item).trim()).filter(Boolean)
  )
  @IsArray()
  @ArrayUnique()
  @IsIn(TIMELINE_EVENT_TYPES, { each: true })
  types?: TimelineEventType[]

  @ApiPropertyOptional({ example: 200, maximum: TIMELINE_MAX_LIMIT })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(TIMELINE_MAX_LIMIT)
  limit?: number
}
