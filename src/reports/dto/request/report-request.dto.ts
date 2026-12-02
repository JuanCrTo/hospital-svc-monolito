import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator'
import { MAX_EXPIRING_DAYS, REPORT_KINDS, ReportKind } from '../../constants/report.constants'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const DATE_MSG = 'La fecha debe tener el formato AAAA-MM-DD'

export class ReportQueryRequestDto {
  @ApiProperty({ example: '2026-11-01', description: 'Inicio del rango (inclusive)' })
  @IsString({ message: 'La fecha inicial es obligatoria' })
  @Matches(DATE, { message: DATE_MSG })
  from: string

  @ApiProperty({ example: '2026-11-30', description: 'Fin del rango (inclusive)' })
  @IsString({ message: 'La fecha final es obligatoria' })
  @Matches(DATE, { message: DATE_MSG })
  to: string

  @ApiPropertyOptional({ description: 'UUID de una sede autorizada, o "all" para todas las sedes autorizadas. Por defecto, la sede activa.' })
  @IsOptional()
  @IsString()
  @Matches(/^(all|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/, { message: 'La sede debe ser un UUID o "all"' })
  facilityId?: string
}

export class LogisticsQueryRequestDto extends ReportQueryRequestDto {
  @ApiPropertyOptional({ default: 90, description: 'Ventana de vencimientos próximos, en días desde hoy' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Los días de vencimiento deben ser un entero' })
  @Min(1, { message: 'Los días de vencimiento deben ser al menos 1' })
  @Max(MAX_EXPIRING_DAYS, { message: `Los días de vencimiento no pueden superar ${MAX_EXPIRING_DAYS}` })
  expiringDays?: number
}

export class CompareQueryRequestDto extends ReportQueryRequestDto {
  @ApiPropertyOptional({ description: 'Inicio del periodo de comparación (por defecto, el periodo anterior de igual duración)' })
  @IsOptional()
  @Matches(DATE, { message: DATE_MSG })
  compareFrom?: string

  @ApiPropertyOptional({ description: 'Fin del periodo de comparación' })
  @IsOptional()
  @Matches(DATE, { message: DATE_MSG })
  compareTo?: string
}

export class ExportQueryRequestDto extends LogisticsQueryRequestDto {
  @ApiProperty({ enum: REPORT_KINDS })
  @IsIn(REPORT_KINDS, { message: 'El reporte debe ser care, financial, logistics o hr' })
  report: ReportKind
}
