import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class SecurityEventResponseDto {
  @ApiProperty() id: string
  @ApiProperty() eventType: string
  @ApiProperty() outcome: string
  @ApiPropertyOptional({ nullable: true }) userId: string | null
  @ApiPropertyOptional({ nullable: true }) email: string | null
  @ApiPropertyOptional({ nullable: true }) tenantId: string | null
  @ApiPropertyOptional({ nullable: true }) ip: string | null
  @ApiPropertyOptional({ nullable: true }) userAgent: string | null
  @ApiPropertyOptional({ nullable: true }) details: Record<string, unknown> | null
  @ApiProperty() occurredAt: Date
}

export class ChainIntegrityResponseDto {
  @ApiProperty({ description: 'audit_logs o security_events' }) table: string
  @ApiProperty({ description: 'Cadena verificada (id del hospital, "platform" o "security")' }) chainKey: string
  @ApiProperty({ description: 'Registros recorridos' }) checked: number
  @ApiProperty({ description: 'La cadena está completa y ningún registro fue alterado' }) valid: boolean
  @ApiPropertyOptional({ nullable: true, description: 'Primer eslabón roto (si lo hay)' }) firstBrokenSeq: number | null
  @ApiPropertyOptional({ nullable: true, description: 'Último hash válido: puede guardarse fuera del sistema como ancla' })
  lastHash: string | null
  @ApiProperty() checkedAt: Date
}
