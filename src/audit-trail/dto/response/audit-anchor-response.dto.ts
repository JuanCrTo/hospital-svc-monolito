import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class AuditAnchorResponseDto {
  @ApiProperty() id: string
  @ApiProperty({ description: 'audit_logs o security_events' }) table: string
  @ApiProperty({ description: 'Cadena (id del hospital, "platform" o "security")' }) chain: string
  @ApiProperty({ description: 'Número de secuencia anclado' }) seq: number
  @ApiProperty({ description: 'Hash del último registro en ese momento' }) hash: string
  @ApiProperty() anchoredAt: Date
  @ApiPropertyOptional({ nullable: true, description: 'Destinos externos donde se publicó (file, webhook); null si solo quedó en la base' })
  publishedTo: string | null
}

export class AuditAnchorRunResponseDto {
  @ApiProperty({ description: 'Cadenas con anclas nuevas' }) anchored: number
  @ApiProperty({ type: [String], description: 'Destinos externos que recibieron el anclaje' }) published: string[]
  @ApiProperty({ description: 'Otro anclaje ya estaba en curso' }) skipped: boolean
}

export class AuditAnchorProblemDto {
  @ApiProperty() anchorId: string
  @ApiProperty() table: string
  @ApiProperty() chain: string
  @ApiProperty() seq: number
  @ApiProperty() anchoredAt: Date
  @ApiProperty({ enum: ['missing', 'hash_mismatch'], description: 'missing = el registro anclado ya no existe; hash_mismatch = fue reescrito' })
  problem: 'missing' | 'hash_mismatch'
}

export class AuditAnchorVerifyResponseDto {
  @ApiProperty({ description: 'Todas las anclas coinciden con la cadena actual' }) valid: boolean
  @ApiProperty() anchorsChecked: number
  @ApiProperty({ type: [AuditAnchorProblemDto] }) problems: AuditAnchorProblemDto[]
  @ApiProperty() checkedAt: Date
}
