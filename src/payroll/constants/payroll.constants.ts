export const PAYROLL_PERMISSIONS = {
  READ: 'payroll:read',
  WRITE: 'payroll:write',
  CONFIG: 'payroll:config',
  APPROVE: 'payroll:approve',
  PAY: 'payroll:pay',
  SELF: 'payroll:self'
} as const

export const CONTRACT_TYPES = ['termino_indefinido', 'termino_fijo', 'prestacion_servicios', 'aprendizaje'] as const
export type ContractType = (typeof CONTRACT_TYPES)[number]

export const SALARY_TYPES = ['ordinario', 'integral'] as const
export type SalaryType = (typeof SALARY_TYPES)[number]

export const PERIOD_TYPES = ['mensual', 'quincenal'] as const
export type PeriodType = (typeof PERIOD_TYPES)[number]

export const PERIOD_STATUSES = ['borrador', 'liquidada', 'aprobada', 'pagada', 'cerrada'] as const
export type PeriodStatus = (typeof PERIOD_STATUSES)[number]

/** Estados en los que el empleado puede ver su colilla (después de la aprobación). */
export const SELF_VISIBLE_STATUSES: PeriodStatus[] = ['aprobada', 'pagada', 'cerrada']

export const LINE_TYPES = ['devengo', 'deduccion', 'aporte_empleador', 'provision'] as const
export type LineType = (typeof LINE_TYPES)[number]

/**
 * Conceptos de entrada. PUNTO DE INTEGRACIÓN CON TURNOS: hoy las horas se ingresan manualmente por empleado y periodo;
 * cuando el módulo de turnos exponga horas trabajadas (extras/nocturnas/dominicales) bastará con que genere estos mismos
 * conceptos (POST /payroll/periods/:id/inputs) sin tocar la liquidación.
 * `surcharge`: parámetro con el recargo sobre la hora ordinaria; `kind`: 'extra' paga hora + recargo, 'surcharge' paga solo el recargo
 * (la hora ordinaria ya está en el salario).
 */
export const HOUR_CONCEPTS = {
  hora_extra_diurna: { surcharge: 'extraDaySurcharge', kind: 'extra', label: 'Hora extra diurna' },
  hora_extra_nocturna: { surcharge: 'extraNightSurcharge', kind: 'extra', label: 'Hora extra nocturna' },
  recargo_nocturno: { surcharge: 'nightSurcharge', kind: 'surcharge', label: 'Recargo nocturno' },
  recargo_dominical: { surcharge: 'sundaySurcharge', kind: 'surcharge', label: 'Recargo dominical/festivo' },
  hora_extra_dominical_diurna: { surcharge: 'extraSundayDaySurcharge', kind: 'extra', label: 'Hora extra dominical diurna' },
  hora_extra_dominical_nocturna: { surcharge: 'extraSundayNightSurcharge', kind: 'extra', label: 'Hora extra dominical nocturna' }
} as const
export type HourConceptType = keyof typeof HOUR_CONCEPTS

/** Conceptos por monto. `salarial`: entra en la base de seguridad social y de prestaciones. */
export const AMOUNT_CONCEPTS = {
  bonificacion_salarial: { lineType: 'devengo', salarial: true, label: 'Bonificación salarial' },
  bonificacion_no_salarial: { lineType: 'devengo', salarial: false, label: 'Bonificación no salarial' },
  libranza: { lineType: 'deduccion', salarial: false, label: 'Libranza' },
  otra_deduccion: { lineType: 'deduccion', salarial: false, label: 'Otra deducción' }
} as const
export type AmountConceptType = keyof typeof AMOUNT_CONCEPTS

export const INPUT_CONCEPT_TYPES = [...Object.keys(HOUR_CONCEPTS), ...Object.keys(AMOUNT_CONCEPTS)] as [string, ...string[]]

/**
 * Qué conceptos aplican según el tipo de contrato (SIMPLIFICACIÓN documentada: confirmar con contabilidad/asesoría legal).
 * - prestacion_servicios: no es nómina (se paga por cuenta de cobro): se omite de la liquidación.
 * - aprendizaje: apoyo de sostenimiento; sin deducciones del empleado, parafiscales ni provisiones; solo salud y ARL del empleador.
 */
export const CONTRACT_RULES: Record<
  ContractType,
  { payable: boolean; employeeDeductions: boolean; employerHealthArl: boolean; employerPensionAndParafiscales: boolean; provisions: boolean; transport: boolean }
> = {
  termino_indefinido: { payable: true, employeeDeductions: true, employerHealthArl: true, employerPensionAndParafiscales: true, provisions: true, transport: true },
  termino_fijo: { payable: true, employeeDeductions: true, employerHealthArl: true, employerPensionAndParafiscales: true, provisions: true, transport: true },
  prestacion_servicios: { payable: false, employeeDeductions: false, employerHealthArl: false, employerPensionAndParafiscales: false, provisions: false, transport: false },
  aprendizaje: { payable: true, employeeDeductions: false, employerHealthArl: true, employerPensionAndParafiscales: false, provisions: false, transport: false }
}

export const PAYROLL_SEQUENCE_SCOPE = 'payroll_period'
export const PAYROLL_NUMBER_PREFIX = 'NOM'
export const PAYROLL_NUMBER_PADDING = 6

/** Campos de PayrollParameters (todos numéricos, configurables por el hospital y año). */
export const PARAMETER_FIELDS = [
  'minimumWage',
  'transportAllowance',
  'transportCapSmmv',
  'monthlyHours',
  'healthEmployeeRate',
  'pensionEmployeeRate',
  'healthEmployerRate',
  'pensionEmployerRate',
  'arlRateClass1',
  'arlRateClass2',
  'arlRateClass3',
  'arlRateClass4',
  'arlRateClass5',
  'compensationFundRate',
  'icbfRate',
  'senaRate',
  'severanceRate',
  'severanceInterestRate',
  'bonusRate',
  'vacationRate',
  'solidarityRate',
  'solidarityThresholdSmmv',
  'contributionCapSmmv',
  'integralBasePercent',
  'sickLeavePayPct',
  'parentalLeavePayPct',
  'vacationDaysPerYear',
  'extraDaySurcharge',
  'extraNightSurcharge',
  'nightSurcharge',
  'sundaySurcharge',
  'extraSundayDaySurcharge',
  'extraSundayNightSurcharge'
] as const
