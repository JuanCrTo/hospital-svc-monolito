import {
  AMOUNT_CONCEPTS,
  AmountConceptType,
  CONTRACT_RULES,
  ContractType,
  HOUR_CONCEPTS,
  HourConceptType,
  LineType,
  PeriodType,
  SalaryType
} from '../constants/payroll.constants'
import { PayrollParameters } from '../interfaces/payroll.interface'
import { applyRate, proportion } from './money.util'

/**
 * Motor de cálculo de la liquidación (función pura, en centavos enteros).
 *
 * IMPORTANTE: los valores legales (salario mínimo, tasas, recargos, topes) llegan SIEMPRE de `PayrollParameters`, configurados
 * por el hospital; aquí no hay ninguno. Las reglas de cálculo (base de cotización, proporcionalidad, provisiones) son una
 * simplificación razonable y DEBEN CONFIRMARSE con contabilidad / asesoría legal antes de usarse en producción.
 *
 * Reglas:
 * - Mes comercial de 30 días (quincena de 15). Un periodo completo paga el mes/quincena completo (feb. y meses de 31 días se
 *   ajustan sobre los días ordinarios); un contrato parcial paga los días calendario cubiertos (tope: la base).
 * - Por día: licencia no remunerada y suspensión (no se paga) > incapacidad (% configurable) > maternidad/paternidad (% configurable)
 *   > ordinario (incluye vacaciones disfrutadas, que se pagan como salario).
 * - IBC (base de cotización) = salario + incapacidad/licencias + horas/recargos + bonificaciones salariales (integral: % configurable),
 *   con piso de 1 SMMV y tope de N SMMV, proporcionales a los días cotizables. El auxilio de transporte NO es base de cotización.
 */

export interface SalaryVersion {
  effectiveFrom: string
  monthlySalaryCents: number
}
export interface AbsenceWindow {
  kind: 'unpaid' | 'sick' | 'parental'
  startDate: string
  endDate: string
}
export interface InputConcept {
  id: string
  conceptType: string
  hours: number | null
  amountCents: number | null
}
export interface CalcLine {
  conceptCode: string
  description: string
  lineType: LineType
  quantity: number | null
  baseCents: number | null
  rate: string | null
  amountCents: number
  source: 'calculado' | 'concepto'
  inputId: string | null
}
export interface CalcResult {
  lines: CalcLine[]
  monthlySalaryCents: number
  daysPaid: number
  daysUnpaid: number
  earnedCents: number
  deductionsCents: number
}

const DAY_MS = 86_400_000
const toTime = (iso: string): number => Date.parse(`${iso}T00:00:00Z`)
const toIso = (time: number): string => new Date(time).toISOString().slice(0, 10)
const maxDate = (a: string, b: string): string => (a > b ? a : b)
const minDate = (a: string, b: string): string => (a < b ? a : b)

export function calculateReceipt(args: {
  params: PayrollParameters
  periodType: PeriodType
  periodStart: string
  periodEnd: string
  contract: { contractType: ContractType; salaryType: SalaryType; startDate: string; endDate: string | null; arlRiskClass: number }
  salaries: SalaryVersion[]
  absences: AbsenceWindow[]
  inputs: InputConcept[]
}): CalcResult {
  const { params, contract } = args
  const rules = CONTRACT_RULES[contract.contractType]
  const windowStart = maxDate(contract.startDate, args.periodStart)
  const windowEnd = contract.endDate ? minDate(contract.endDate, args.periodEnd) : args.periodEnd
  if (windowStart > windowEnd) throw new Error('Contract does not cover the period')

  const salaries = [...args.salaries].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
  const salaryAt = (day: string): number => {
    let found: number | null = null
    for (const version of salaries) if (version.effectiveFrom <= day) found = version.monthlySalaryCents
    if (found === null) throw new Error('No salary version in effect')
    return found
  }

  // ── Clasificación día a día ────────────────────────────────────────────
  const priority = { unpaid: 3, sick: 2, parental: 1 } as const
  type Group = { salary: number; ordinary: number; sick: number; parental: number; unpaid: number }
  const groups = new Map<number, Group>()
  let totalDays = 0
  let lastSalary = 0
  for (let t = toTime(windowStart); t <= toTime(windowEnd); t += DAY_MS) {
    const day = toIso(t)
    const salary = salaryAt(day)
    lastSalary = salary
    const group = groups.get(salary) ?? { salary, ordinary: 0, sick: 0, parental: 0, unpaid: 0 }
    groups.set(salary, group)
    let cls: 'ordinary' | 'unpaid' | 'sick' | 'parental' = 'ordinary'
    let best = 0
    for (const absence of args.absences) {
      if (absence.startDate <= day && day <= absence.endDate && priority[absence.kind] > best) {
        best = priority[absence.kind]
        cls = absence.kind
      }
    }
    group[cls] += 1
    totalDays += 1
  }

  const basis = args.periodType === 'mensual' ? 30 : 15
  const fullCoverage = windowStart === args.periodStart && windowEnd === args.periodEnd
  const commercialDays = fullCoverage ? basis : Math.min(basis, totalDays)
  // El ajuste a mes comercial se aplica a los días ordinarios del último salario vigente.
  const lastGroup = groups.get(lastSalary) as Group
  lastGroup.ordinary = Math.max(0, lastGroup.ordinary + (commercialDays - totalDays))

  const sum = (key: 'ordinary' | 'sick' | 'parental' | 'unpaid'): number => [...groups.values()].reduce((acc, g) => acc + g[key], 0)
  const ordinaryDays = sum('ordinary')
  const sickDays = sum('sick')
  const parentalDays = sum('parental')
  const unpaidDays = sum('unpaid')
  const contributionDays = ordinaryDays + sickDays + parentalDays

  const lines: CalcLine[] = []
  const add = (line: Omit<CalcLine, 'source' | 'inputId'> & { source?: 'calculado' | 'concepto'; inputId?: string | null }): void => {
    if (line.amountCents === 0 && line.conceptCode !== 'SALARIO') return
    lines.push({ source: 'calculado', inputId: null, ...line })
  }
  const rateText = (rate: number | string): string => String(Math.round(Number(rate) * 10000) / 10000)

  // ── Devengos ───────────────────────────────────────────────────────────
  let salaryCents = 0
  let sickCents = 0
  let parentalCents = 0
  for (const group of groups.values()) {
    salaryCents += proportion(group.salary, group.ordinary, 30)
    sickCents += applyRate(proportion(group.salary, group.sick, 30), params.sickLeavePayPct)
    parentalCents += applyRate(proportion(group.salary, group.parental, 30), params.parentalLeavePayPct)
  }
  const monthlySalary = lastSalary
  add({ conceptCode: 'SALARIO', description: 'Salario', lineType: 'devengo', quantity: ordinaryDays, baseCents: monthlySalary, rate: null, amountCents: salaryCents })
  add({ conceptCode: 'INCAPACIDAD', description: 'Incapacidad', lineType: 'devengo', quantity: sickDays, baseCents: monthlySalary, rate: rateText(params.sickLeavePayPct), amountCents: sickCents })
  add({ conceptCode: 'LICENCIA_PARENTAL', description: 'Licencia de maternidad/paternidad', lineType: 'devengo', quantity: parentalDays, baseCents: monthlySalary, rate: rateText(params.parentalLeavePayPct), amountCents: parentalCents })

  let transportCents = 0
  const transportEligible = rules.transport && contract.salaryType === 'ordinario' && monthlySalary <= proportion(Math.round(params.minimumWage * 100), params.transportCapSmmv, 1)
  if (transportEligible) {
    transportCents = proportion(Math.round(params.transportAllowance * 100), ordinaryDays, 30)
    add({ conceptCode: 'AUXILIO_TRANSPORTE', description: 'Auxilio de transporte', lineType: 'devengo', quantity: ordinaryDays, baseCents: Math.round(params.transportAllowance * 100), rate: null, amountCents: transportCents })
  }

  let salarialExtraCents = 0
  for (const input of args.inputs) {
    if (input.conceptType in HOUR_CONCEPTS) {
      const concept = HOUR_CONCEPTS[input.conceptType as HourConceptType]
      const surcharge = params[concept.surcharge as keyof PayrollParameters] as number
      const ordinaryValue = proportion(monthlySalary, input.hours as number, params.monthlyHours)
      const totalRate = concept.kind === 'extra' ? 100 + surcharge : surcharge
      const amount = applyRate(ordinaryValue, totalRate)
      salarialExtraCents += amount
      add({ conceptCode: input.conceptType.toUpperCase(), description: concept.label, lineType: 'devengo', quantity: input.hours, baseCents: ordinaryValue, rate: rateText(totalRate), amountCents: amount, source: 'concepto', inputId: input.id })
    } else if (input.conceptType in AMOUNT_CONCEPTS) {
      const concept = AMOUNT_CONCEPTS[input.conceptType as AmountConceptType]
      const amount = input.amountCents as number
      if (concept.lineType === 'devengo') {
        if (concept.salarial) salarialExtraCents += amount
      }
      add({ conceptCode: input.conceptType.toUpperCase(), description: concept.label, lineType: concept.lineType, quantity: null, baseCents: null, rate: null, amountCents: amount, source: 'concepto', inputId: input.id })
    }
  }

  // ── Base de cotización ─────────────────────────────────────────────────
  const salarialIncome = salaryCents + sickCents + parentalCents + salarialExtraCents
  const minWageCents = Math.round(params.minimumWage * 100)
  let ibc = contract.salaryType === 'integral' ? applyRate(salarialIncome, params.integralBasePercent) : salarialIncome
  if (contributionDays === 0) ibc = 0
  else {
    const floor = proportion(minWageCents, contributionDays, 30)
    const cap = proportion(proportion(minWageCents, params.contributionCapSmmv, 1), contributionDays, 30)
    ibc = Math.min(Math.max(ibc, floor), cap)
  }

  // ── Deducciones del empleado ───────────────────────────────────────────
  if (rules.employeeDeductions) {
    add({ conceptCode: 'SALUD_EMPLEADO', description: 'Aporte a salud (empleado)', lineType: 'deduccion', quantity: null, baseCents: ibc, rate: rateText(params.healthEmployeeRate), amountCents: applyRate(ibc, params.healthEmployeeRate) })
    add({ conceptCode: 'PENSION_EMPLEADO', description: 'Aporte a pensión (empleado)', lineType: 'deduccion', quantity: null, baseCents: ibc, rate: rateText(params.pensionEmployeeRate), amountCents: applyRate(ibc, params.pensionEmployeeRate) })
    const threshold = proportion(proportion(minWageCents, params.solidarityThresholdSmmv, 1), contributionDays, 30)
    if (ibc > threshold) {
      add({ conceptCode: 'FONDO_SOLIDARIDAD', description: 'Fondo de solidaridad pensional', lineType: 'deduccion', quantity: null, baseCents: ibc, rate: rateText(params.solidarityRate), amountCents: applyRate(ibc, params.solidarityRate) })
    }
  }

  // ── Aportes del empleador ──────────────────────────────────────────────
  const arlRates = [params.arlRateClass1, params.arlRateClass2, params.arlRateClass3, params.arlRateClass4, params.arlRateClass5]
  const employer = (code: string, description: string, rate: number): void =>
    add({ conceptCode: code, description, lineType: 'aporte_empleador', quantity: null, baseCents: ibc, rate: rateText(rate), amountCents: applyRate(ibc, rate) })
  if (rules.employerHealthArl) {
    employer('SALUD_EMPLEADOR', 'Aporte a salud (empleador)', params.healthEmployerRate)
    employer('ARL', `ARL clase de riesgo ${contract.arlRiskClass}`, arlRates[contract.arlRiskClass - 1])
  }
  if (rules.employerPensionAndParafiscales) {
    employer('PENSION_EMPLEADOR', 'Aporte a pensión (empleador)', params.pensionEmployerRate)
    employer('CAJA_COMPENSACION', 'Caja de compensación familiar', params.compensationFundRate)
    employer('ICBF', 'ICBF', params.icbfRate)
    employer('SENA', 'SENA', params.senaRate)
  }

  // ── Provisiones ────────────────────────────────────────────────────────
  if (rules.provisions) {
    const provision = (code: string, description: string, base: number, rate: number): number => {
      const amount = applyRate(base, rate)
      add({ conceptCode: code, description, lineType: 'provision', quantity: null, baseCents: base, rate: rateText(rate), amountCents: amount })
      return amount
    }
    if (contract.salaryType === 'ordinario') {
      const prestationalBase = salarialIncome + transportCents
      const severance = provision('PROV_CESANTIAS', 'Provisión de cesantías', prestationalBase, params.severanceRate)
      provision('PROV_INTERESES_CESANTIAS', 'Provisión de intereses sobre cesantías', severance, params.severanceInterestRate)
      provision('PROV_PRIMA', 'Provisión de prima de servicios', prestationalBase, params.bonusRate)
    }
    provision('PROV_VACACIONES', 'Provisión de vacaciones', salaryCents, params.vacationRate)
  }

  const earnedCents = lines.filter(l => l.lineType === 'devengo').reduce((acc, l) => acc + l.amountCents, 0)
  const deductionsCents = lines.filter(l => l.lineType === 'deduccion').reduce((acc, l) => acc + l.amountCents, 0)
  return { lines, monthlySalaryCents: monthlySalary, daysPaid: contributionDays, daysUnpaid: unpaidDays, earnedCents, deductionsCents }
}
