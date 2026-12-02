import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'

export class ProviderDirectoryQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Filtrar por especialidad' })
  @IsOptional()
  @IsUUID()
  specialtyId?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Filtrar por sede donde atiende' })
  @IsOptional()
  @IsUUID()
  facilityId?: string

  @ApiPropertyOptional({ example: 'gomez', description: 'Búsqueda por nombre o título' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string
}
