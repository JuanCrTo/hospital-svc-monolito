import { applyDecorators } from '@nestjs/common'
import { ApiProperty } from '@nestjs/swagger'
import { IsNumber, Max, Min } from 'class-validator'

const Pct = (max = 100) =>
  applyDecorators(ApiProperty({ minimum: 0, maximum: max }), IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false }), Min(0), Max(max))
const Money = () => applyDecorators(ApiProperty({ minimum: 0 }), IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }), Min(0), Max(999999999999))
const Smmv = (max = 1000) => applyDecorators(ApiProperty({ minimum: 0 }), IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }), Min(0.01), Max(max))

/**
 * Parámetros de nómina de un año. Los valores NO tienen defecto ni se siembran: el hospital los configura y deben
 * confirmarse con contabilidad/asesoría legal. Porcentajes en puntos porcentuales (8.5 = 8,5 %).
 */
export class UpsertPayrollParametersRequestDto {
  @Money() minimumWage: number
  @Money() transportAllowance: number
  @Smmv(100) transportCapSmmv: number
  @ApiProperty({ description: 'Horas ordinarias al mes (divisor del valor de la hora)' }) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(744) monthlyHours: number
  @Pct() healthEmployeeRate: number
  @Pct() pensionEmployeeRate: number
  @Pct() healthEmployerRate: number
  @Pct() pensionEmployerRate: number
  @Pct() arlRateClass1: number
  @Pct() arlRateClass2: number
  @Pct() arlRateClass3: number
  @Pct() arlRateClass4: number
  @Pct() arlRateClass5: number
  @Pct() compensationFundRate: number
  @Pct() icbfRate: number
  @Pct() senaRate: number
  @Pct() severanceRate: number
  @Pct() severanceInterestRate: number
  @Pct() bonusRate: number
  @Pct() vacationRate: number
  @Pct() solidarityRate: number
  @Smmv() solidarityThresholdSmmv: number
  @Smmv() contributionCapSmmv: number
  @ApiProperty({ description: 'Porcentaje del salario integral que forma la base de cotización' }) @Pct() integralBasePercent: number
  @ApiProperty({ description: 'Porcentaje del salario que paga el empleador en incapacidad' }) @Pct() sickLeavePayPct: number
  @ApiProperty({ description: 'Porcentaje del salario que paga el empleador en licencia de maternidad/paternidad' }) @Pct() parentalLeavePayPct: number
  @ApiProperty({ description: 'Días de vacaciones (hábiles) que se causan por año de servicio' }) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(365) vacationDaysPerYear: number
  @Pct(300) extraDaySurcharge: number
  @Pct(300) extraNightSurcharge: number
  @Pct(300) nightSurcharge: number
  @Pct(300) sundaySurcharge: number
  @Pct(300) extraSundayDaySurcharge: number
  @Pct(300) extraSundayNightSurcharge: number
}
