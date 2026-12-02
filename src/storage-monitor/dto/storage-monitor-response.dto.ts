import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class StorageTenantTotalsDto {
  @ApiProperty() tenantId: string
  @ApiProperty() tenantName: string
  @ApiProperty() activeFiles: number
  @ApiProperty() activeBytes: number
  @ApiProperty({ description: 'Anulados o de orden cancelada (se conservan por trazabilidad)' }) voidedFiles: number
  @ApiProperty() voidedBytes: number
  @ApiProperty({ description: 'Con retención vencida: solo candidatos a revisión, nunca se borran solos' }) expiredFiles: number
}

export class StorageMonitorRunDto {
  @ApiProperty() id: string
  @ApiProperty() ranAt: Date
  @ApiProperty({ enum: ['scheduled', 'manual'] }) trigger: 'scheduled' | 'manual'
  @ApiProperty() provider: string
  @ApiProperty({ enum: ['ok', 'warning', 'critical', 'error'] }) status: 'ok' | 'warning' | 'critical' | 'error'
  @ApiProperty() orphansChecked: boolean
  @ApiPropertyOptional({ nullable: true }) orphanCount: number | null
  @ApiProperty({ type: 'array', items: { type: 'object' } }) metrics: Array<Record<string, unknown>> | object[]
  @ApiProperty({ type: [StorageTenantTotalsDto] }) tenants: StorageTenantTotalsDto[]
  @ApiProperty({ type: 'array', items: { type: 'object' } }) orphanFolders: Array<{ folder: string; count: number }>
  @ApiProperty({ type: 'array', items: { type: 'object' } }) alerts: object[]
  @ApiPropertyOptional({ nullable: true }) error: string | null
  @ApiProperty() durationMs: number
  @ApiProperty() scheduleEnabled: boolean
  @ApiProperty() warnPct: number
  @ApiProperty() criticalPct: number
}

export class StorageMonitorStatusDto {
  @ApiPropertyOptional({ type: StorageMonitorRunDto, nullable: true }) latest: StorageMonitorRunDto | null
  @ApiProperty({ type: [StorageMonitorRunDto] }) history: StorageMonitorRunDto[]
}
