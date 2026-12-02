import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { AUDIT_ACTIONS, AuditTrailAction } from '../../constants/audit-trail.constants'

export class AuditLogResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  actorUserId: string | null

  @ApiPropertyOptional({ nullable: true })
  actorEmail: string | null

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  tenantId: string | null

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  facilityId: string | null

  @ApiProperty({ enum: AUDIT_ACTIONS })
  action: AuditTrailAction

  @ApiProperty()
  resourceType: string

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  resourceId: string | null

  @ApiProperty()
  timestamp: Date

  @ApiPropertyOptional({ nullable: true })
  ip: string | null

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  requestId: string | null

  @ApiPropertyOptional({ type: Object, nullable: true, description: 'Con claves sensibles redactadas' })
  beforeSummary: Record<string, unknown> | null

  @ApiPropertyOptional({ type: Object, nullable: true, description: 'Con claves sensibles redactadas' })
  afterSummary: Record<string, unknown> | null
}

export class AuditLogPageResponseDto {
  @ApiProperty({ type: [AuditLogResponseDto] })
  items: AuditLogResponseDto[]

  @ApiPropertyOptional({ nullable: true, description: 'Cursor para la siguiente página' })
  nextCursor: string | null

  @ApiProperty()
  from: Date

  @ApiProperty()
  to: Date
}
