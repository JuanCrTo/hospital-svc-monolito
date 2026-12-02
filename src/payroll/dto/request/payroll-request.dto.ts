import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator'
import { CONTRACT_TYPES, ContractType, INPUT_CONCEPT_TYPES, PERIOD_TYPES, PeriodType, SALARY_TYPES, SalaryType } from '../../constants/payroll.constants'

export class CreateContractRequestDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() employeeId: string
  @ApiProperty({ enum: CONTRACT_TYPES }) @IsIn(CONTRACT_TYPES) contractType: ContractType
  @ApiProperty({ enum: SALARY_TYPES }) @IsIn(SALARY_TYPES) salaryType: SalaryType
  @ApiProperty({ example: '2026-01-01' }) @IsDateString({ strict: true }) startDate: string
  @ApiPropertyOptional({ description: 'Obligatoria en término fijo y aprendizaje' }) @IsOptional() @IsDateString({ strict: true }) endDate?: string
  @ApiPropertyOptional({ description: 'Por defecto, el cargo de la ficha' }) @IsOptional() @IsString() @MaxLength(160) positionTitle?: string
  @ApiPropertyOptional({ format: 'uuid', description: 'Por defecto, el departamento de la ficha' }) @IsOptional() @IsUUID() departmentId?: string
  @ApiProperty({ minimum: 1, maximum: 5 }) @Type(() => Number) @IsInt() @Min(1) @Max(5) arlRiskClass: number
  @ApiProperty({ description: 'Salario mensual inicial (primera versión del historial)' }) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(999999999999) baseSalary: number
}

export class SalaryChangeRequestDto {
  @ApiProperty() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(999999999999) baseSalary: number
  @ApiProperty({ example: '2026-07-01', description: 'Vigencia: posterior a la última versión del contrato' }) @IsDateString({ strict: true }) effectiveFrom: string
  @ApiProperty() @IsString() @MinLength(5) @MaxLength(500) reason: string
}

export class TerminateContractRequestDto {
  @ApiProperty() @IsDateString({ strict: true }) endDate: string
  @ApiProperty() @IsString() @MinLength(5) @MaxLength(500) reason: string
}

export class ContractQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() employeeId?: string
}

export class CreatePeriodRequestDto {
  @ApiProperty({ enum: PERIOD_TYPES }) @IsIn(PERIOD_TYPES) periodType: PeriodType
  @ApiProperty({ example: '2026-11-01' }) @IsDateString({ strict: true }) periodStart: string
  @ApiProperty({ example: '2026-11-30' }) @IsDateString({ strict: true }) periodEnd: string
}

export class CreateInputRequestDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() employeeId: string
  @ApiProperty({ enum: INPUT_CONCEPT_TYPES }) @IsIn(INPUT_CONCEPT_TYPES) conceptType: string
  @ApiPropertyOptional({ description: 'Horas (conceptos de horas extra y recargos)' }) @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(744) hours?: number
  @ApiPropertyOptional({ description: 'Valor (bonificaciones y deducciones)' }) @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(999999999999) amount?: number
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) description?: string
}

export class ReasonRequestDto {
  @ApiProperty() @IsString() @MinLength(5) @MaxLength(300) reason: string
}

export class AsOfQueryRequestDto {
  @ApiPropertyOptional({ example: '2026-11-16' }) @IsOptional() @IsDateString({ strict: true }) asOf?: string
}
