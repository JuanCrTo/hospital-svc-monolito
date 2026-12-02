import { ChainIntegrityResponseDto } from './security-event-response.dto'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class AuditCountItemDto {
  @ApiProperty()
  key: string

  @ApiProperty()
  count: number
}

export class AuditActorCountDto {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  actorUserId: string | null

  @ApiPropertyOptional({ nullable: true })
  actorEmail: string | null

  @ApiProperty()
  count: number
}

export class AuditDayCountDto {
  @ApiProperty({ example: '2026-11-14', description: 'Día en America/Bogota' })
  day: string

  @ApiProperty()
  count: number
}

export class AuditStatsResponseDto {
  @ApiProperty()
  from: Date

  @ApiProperty()
  to: Date

  @ApiProperty()
  total: number

  @ApiProperty({ type: [AuditCountItemDto] })
  byAction: AuditCountItemDto[]

  @ApiProperty({ type: [AuditCountItemDto] })
  byResourceType: AuditCountItemDto[]

  @ApiProperty({ type: [AuditActorCountDto] })
  topActors: AuditActorCountDto[]

  @ApiProperty({ type: [AuditDayCountDto] })
  byDay: AuditDayCountDto[]

  @ApiProperty({ description: 'Eventos entre 22:00 y 06:00 (America/Bogota)' })
  offHoursCount: number

  @ApiProperty({ description: 'Eventos EXPORT' })
  exportCount: number

  @ApiProperty({ description: 'Eventos PRINT' })
  printCount: number
}

export class AuditIntegrityResponseDto {
  @ApiProperty()
  triggerName: string

  @ApiProperty({ description: 'El trigger append-only existe' })
  triggerExists: boolean

  @ApiProperty({ description: 'El trigger está habilitado (tgenabled <> D)' })
  triggerEnabled: boolean

  @ApiProperty({ description: 'RLS habilitado en audit_logs' })
  rowLevelSecurity: boolean

  @ApiProperty()
  totalRecords: number

  @ApiPropertyOptional({ nullable: true })
  firstEventAt: Date | null

  @ApiPropertyOptional({ nullable: true })
  lastEventAt: Date | null

  @ApiProperty({ description: 'Verificación de la cadena de hashes del hospital', type: () => ChainIntegrityResponseDto })
  chain: ChainIntegrityResponseDto

  @ApiProperty()
  checkedAt: Date
}
