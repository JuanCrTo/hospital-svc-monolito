export interface PayrollActor {
  userId: string
  tenantId: string
  facilityId: string | null
}

/** Parámetros de nómina de un año (valores configurados por el hospital; nunca sembrados). */
export interface PayrollParameters {
  year: number
  minimumWage: number
  transportAllowance: number
  transportCapSmmv: number
  monthlyHours: number
  healthEmployeeRate: number
  pensionEmployeeRate: number
  healthEmployerRate: number
  pensionEmployerRate: number
  arlRateClass1: number
  arlRateClass2: number
  arlRateClass3: number
  arlRateClass4: number
  arlRateClass5: number
  compensationFundRate: number
  icbfRate: number
  senaRate: number
  severanceRate: number
  severanceInterestRate: number
  bonusRate: number
  vacationRate: number
  solidarityRate: number
  solidarityThresholdSmmv: number
  contributionCapSmmv: number
  integralBasePercent: number
  sickLeavePayPct: number
  parentalLeavePayPct: number
  vacationDaysPerYear: number
  extraDaySurcharge: number
  extraNightSurcharge: number
  nightSurcharge: number
  sundaySurcharge: number
  extraSundayDaySurcharge: number
  extraSundayNightSurcharge: number
}
