import { ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator'
import { AUDIT_ACTIONS, AUDIT_DEFAULT_LIMIT, AUDIT_MAX_LIMIT, AuditTrailAction } from '../../constants/audit-trail.constants'

// Acepta "a,b" o ?x=a&x=b
const toArray = ({ value }: { value: unknown }): unknown =>
  value === undefined || value === null || value === ''
    ? undefined
    : (Array.isArray(value) ? value : String(value).split(',')).map(item => String(item).trim()).filter(item => item.length > 0)

/** Rango temporal (por defecto últimas 24 h, máximo 92 días). */
export class AuditRangeRequestDto {
  @ApiPropertyOptional({ example: '2026-11-13T00:00:00Z', description: 'Desde (inclusive). Por defecto: to - 24 h' })
  @IsOptional()
  @IsDateString()
  from?: string

  @ApiPropertyOptional({ example: '2026-11-14T00:00:00Z', description: 'Hasta (exclusive). Por defecto: ahora' })
  @IsOptional()
  @IsDateString()
  to?: string
}

/** Paginación por cursor + filtro de acciones (trazas). */
export class AuditPageRequestDto extends AuditRangeRequestDto {
  @ApiPropertyOptional({ enum: AUDIT_ACTIONS, isArray: true, description: 'Lista separada por comas' })
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @IsIn(AUDIT_ACTIONS, { each: true })
  actions?: AuditTrailAction[]

  @ApiPropertyOptional({ description: 'Cursor opaco devuelto como nextCursor' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string

  @ApiPropertyOptional({ default: AUDIT_DEFAULT_LIMIT, maximum: AUDIT_MAX_LIMIT })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(AUDIT_MAX_LIMIT)
  limit?: number
}

/** Filtros completos de la consulta de bitácora. */
export class AuditLogQueryRequestDto extends AuditPageRequestDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Usuario actor' })
  @IsOptional()
  @IsUUID()
  actorUserId?: string

  @ApiPropertyOptional({ type: [String], description: 'Tipos de recurso separados por comas' })
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  resourceTypes?: string[]

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  resourceId?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  facilityId?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  requestId?: string

  @ApiPropertyOptional({ example: '10.0.0.1' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  ip?: string

  @ApiPropertyOptional({ description: 'Texto libre sobre before/after summary' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string
}

/** Consulta de plataforma: tenant opcional. */
export class PlatformAuditLogQueryRequestDto extends AuditLogQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Filtrar por tenant (vacío: todos)' })
  @IsOptional()
  @IsUUID()
  tenantId?: string
}
