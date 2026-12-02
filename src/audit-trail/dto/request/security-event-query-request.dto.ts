import { ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsDateString, IsEmail, IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator'

export const SECURITY_EVENT_TYPES = [
  'sign_in',
  'refresh',
  'refresh_reuse',
  'logout',
  'context_switch',
  'password_reset_request',
  'password_reset_confirm',
  'invitation_accept'
] as const
export const SECURITY_EVENT_OUTCOMES = ['success', 'failure', 'blocked'] as const

export class SecurityEventQueryRequestDto {
  @ApiPropertyOptional({ enum: SECURITY_EVENT_TYPES })
  @IsOptional()
  @IsIn(SECURITY_EVENT_TYPES)
  eventType?: string

  @ApiPropertyOptional({ enum: SECURITY_EVENT_OUTCOMES })
  @IsOptional()
  @IsIn(SECURITY_EVENT_OUTCOMES)
  outcome?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  userId?: string

  @ApiPropertyOptional({ example: '2026-11-13T00:00:00Z' })
  @IsOptional()
  @IsDateString()
  from?: string

  @ApiPropertyOptional({ example: '2026-11-14T00:00:00Z' })
  @IsOptional()
  @IsDateString()
  to?: string

  @ApiPropertyOptional({ default: 100, maximum: 500 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number
}

/** Plataforma: además puede filtrar por hospital y por correo (incluye intentos sin hospital). */
export class PlatformSecurityEventQueryRequestDto extends SecurityEventQueryRequestDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  tenantId?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string
}

export class PlatformIntegrityQueryRequestDto {
  @ApiPropertyOptional({ description: 'Hospital cuya cadena de audit_logs se verifica; sin valor se verifica la cadena de security_events' })
  @IsOptional()
  @IsUUID()
  tenantId?: string
}
