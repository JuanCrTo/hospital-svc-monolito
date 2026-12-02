import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class AuthContextResponseDto {
  @ApiProperty({ format: 'uuid' })
  tenantId: string

  @ApiPropertyOptional({ example: 'Hospital Central', description: 'Nombre del hospital, para mostrarlo en el selector' })
  tenantName?: string

  @ApiProperty({ format: 'uuid', nullable: true })
  facilityId: string | null

  @ApiPropertyOptional({ example: 'Sede Norte', nullable: true, description: 'Nombre de la sede; null si el contexto abarca todas' })
  facilityName?: string | null

  @ApiProperty({ example: 1 })
  permissionsVersion: number
}
