import { ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import { IsBoolean, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator'
import { DEFAULT_SECURITY_HOURS, MAX_SECURITY_HOURS } from '../../constants/admin-dashboard.constants'

const DATE = /^\d{4}-\d{2}-\d{2}$/

export class DashboardScopeQueryDto {
  @ApiPropertyOptional({ description: 'UUID de una sede autorizada, o "all". Por defecto, todo lo que el usuario puede ver.' })
  @IsOptional()
  @IsString()
  @Matches(/^(all|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/, { message: 'La sede debe ser un UUID o "all"' })
  facilityId?: string
}

export class SecurityQueryDto extends DashboardScopeQueryDto {
  @ApiPropertyOptional({ default: DEFAULT_SECURITY_HOURS, description: 'Ventana en horas hacia atrás' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Las horas deben ser un entero' })
  @Min(1, { message: 'Las horas deben ser al menos 1' })
  @Max(MAX_SECURITY_HOURS, { message: `Las horas no pueden superar ${MAX_SECURITY_HOURS}` })
  hours?: number
}

export class IntegrityQueryDto extends DashboardScopeQueryDto {
  @ApiPropertyOptional({ default: true, description: 'Recorrer toda la cadena de hashes del hospital (más lento en bitácoras grandes)' })
  @IsOptional()
  @Transform(({ value }) => (value === 'false' || value === false ? false : value === 'true' || value === true ? true : value))
  @IsBoolean({ message: 'verifyChain debe ser true o false' })
  verifyChain?: boolean
}

export class UsageQueryDto extends DashboardScopeQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01', description: 'Inicio (inclusive). Por defecto, hace 7 días.' })
  @IsOptional()
  @Matches(DATE, { message: 'La fecha debe tener el formato AAAA-MM-DD' })
  from?: string

  @ApiPropertyOptional({ example: '2026-11-30', description: 'Fin (inclusive). Por defecto, hoy.' })
  @IsOptional()
  @Matches(DATE, { message: 'La fecha debe tener el formato AAAA-MM-DD' })
  to?: string
}
