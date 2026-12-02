import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsOptional } from 'class-validator'

export class RunStorageMonitorRequestDto {
  @ApiPropertyOptional({ description: 'Además busca archivos huérfanos (lista el almacenamiento; más lento). Por defecto true.' })
  @IsOptional()
  @IsBoolean()
  checkOrphans?: boolean
}
