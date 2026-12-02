import { ContractType, PeriodType, SalaryType } from '../constants/payroll.constants'
import { PayrollParameters } from '../interfaces/payroll.interface'
import { calculateReceipt } from './payroll-calculator'

const PARAMS: PayrollParameters = {
  year: 2026,
  minimumWage: 1_000_000,
  transportAllowance: 150_000,
  transportCapSmmv: 2,
  monthlyHours: 240,
  healthEmployeeRate: 4,
  pensionEmployeeRate: 4,
  healthEmployerRate: 8.5,
  pensionEmployerRate: 12,
  arlRateClass1: 0.522,
  arlRateClass2: 1.044,
  arlRateClass3: 2.436,
  arlRateClass4: 4.35,
  arlRateClass5: 6.96,
  compensationFundRate: 4,
  icbfRate: 3,
  senaRate: 2,
  severanceRate: 8.33,
  severanceInterestRate: 12,
  bonusRate: 8.33,
  vacationRate: 4.17,
  solidarityRate: 1,
  solidarityThresholdSmmv: 4,
  contributionCapSmmv: 25,
  integralBasePercent: 70,
  sickLeavePayPct: 66.67,
  parentalLeavePayPct: 100,
  vacationDaysPerYear: 15,
  extraDaySurcharge: 25,
  extraNightSurcharge: 75,
  nightSurcharge: 35,
  sundaySurcharge: 75,
  extraSundayDaySurcharge: 100,
  extraSundayNightSurcharge: 150
}

type Args = Parameters<typeof calculateReceipt>[0]
const SALARY = 2_000_000_00 // 2.000.000 en centavos

function build(overrides: Partial<Omit<Args, 'contract'>> & { contract?: Partial<Args['contract']> } = {}): Args {
  const { contract, ...rest } = overrides
  return {
    params: PARAMS,
    periodType: 'mensual' as PeriodType,
    periodStart: '2026-03-01',
    periodEnd: '2026-03-31',
    contract: {
      contractType: 'termino_indefinido' as ContractType,
      salaryType: 'ordinario' as SalaryType,
      startDate: '2020-01-01',
      endDate: null,
      arlRiskClass: 1,
      ...contract
    },
    salaries: [{ effectiveFrom: '2020-01-01', monthlySalaryCents: SALARY }],
    absences: [],
    inputs: [],
    ...rest
  }
}
const line = (result: ReturnType<typeof calculateReceipt>, code: string) => result.lines.find(l => l.conceptCode === code)

describe('calculateReceipt (liquidación de nómina)', () => {
  describe('caso base: mes completo, contrato indefinido, salario ordinario', () => {
    const result = calculateReceipt(build())

    it('paga el mes comercial completo (30 días) aunque marzo tenga 31', () => {
      expect(line(result, 'SALARIO')).toMatchObject({ quantity: 30, amountCents: SALARY })
      expect(result.daysPaid).toBe(30)
      expect(result.daysUnpaid).toBe(0)
    })

    it('agrega auxilio de transporte si el salario no supera 2 SMMV (salario = 2 SMMV exacto)', () => {
      expect(line(result, 'AUXILIO_TRANSPORTE')?.amountCents).toBe(15_000_000)
    })

    it('calcula las deducciones del empleado sobre el IBC', () => {
      expect(line(result, 'SALUD_EMPLEADO')?.amountCents).toBe(8_000_000)
      expect(line(result, 'PENSION_EMPLEADO')?.amountCents).toBe(8_000_000)
      expect(result.deductionsCents).toBe(16_000_000)
    })

    it('no aplica fondo de solidaridad por debajo de 4 SMMV', () => {
      expect(line(result, 'FONDO_SOLIDARIDAD')).toBeUndefined()
    })

    it('incluye aportes del empleador, parafiscales y provisiones', () => {
      for (const code of [
        'SALUD_EMPLEADOR',
        'ARL',
        'PENSION_EMPLEADOR',
        'CAJA_COMPENSACION',
        'ICBF',
        'SENA',
        'PROV_CESANTIAS',
        'PROV_INTERESES_CESANTIAS',
        'PROV_PRIMA',
        'PROV_VACACIONES'
      ]) {
        expect(line(result, code)).toBeDefined()
      }
      expect(line(result, 'SALUD_EMPLEADOR')?.amountCents).toBe(17_000_000)
    })

    it('la base de prestaciones incluye el auxilio de transporte y la de vacaciones no', () => {
      expect(line(result, 'PROV_CESANTIAS')?.baseCents).toBe(SALARY + 15_000_000)
      expect(line(result, 'PROV_VACACIONES')?.baseCents).toBe(SALARY)
    })

    it('el total devengado suma salario y transporte', () => {
      expect(result.earnedCents).toBe(SALARY + 15_000_000)
      expect(result.monthlySalaryCents).toBe(SALARY)
    })
  })

  describe('auxilio de transporte', () => {
    it('no se paga si el salario supera el tope de 2 SMMV', () => {
      const result = calculateReceipt(build({ salaries: [{ effectiveFrom: '2020-01-01', monthlySalaryCents: 200_000_001 }] }))

      expect(line(result, 'AUXILIO_TRANSPORTE')).toBeUndefined()
    })

    it('no se paga a salario integral', () => {
      const result = calculateReceipt(
        build({ contract: { salaryType: 'integral' }, salaries: [{ effectiveFrom: '2020-01-01', monthlySalaryCents: 100_000_000 }] })
      )

      expect(line(result, 'AUXILIO_TRANSPORTE')).toBeUndefined()
    })
  })

  describe('base de cotización (IBC)', () => {
    it('aplica el piso de 1 SMMV', () => {
      const result = calculateReceipt(build({ salaries: [{ effectiveFrom: '2020-01-01', monthlySalaryCents: 50_000_000 }] }))

      expect(line(result, 'SALUD_EMPLEADO')?.baseCents).toBe(100_000_000)
    })

    it('aplica el tope de 25 SMMV', () => {
      const result = calculateReceipt(build({ salaries: [{ effectiveFrom: '2020-01-01', monthlySalaryCents: 5_000_000_000 }] }))

      expect(line(result, 'SALUD_EMPLEADO')?.baseCents).toBe(2_500_000_000)
    })

    it('el salario integral cotiza sobre el 70 %', () => {
      const result = calculateReceipt(
        build({ contract: { salaryType: 'integral' }, salaries: [{ effectiveFrom: '2020-01-01', monthlySalaryCents: 1_000_000_000 }] })
      )

      expect(line(result, 'SALUD_EMPLEADO')?.baseCents).toBe(700_000_000)
    })

    it('cobra fondo de solidaridad cuando el IBC supera 4 SMMV', () => {
      const result = calculateReceipt(build({ salaries: [{ effectiveFrom: '2020-01-01', monthlySalaryCents: 500_000_000 }] }))

      expect(line(result, 'FONDO_SOLIDARIDAD')?.amountCents).toBe(5_000_000)
    })

    it('el salario integral no genera provisiones de cesantías ni prima', () => {
      const result = calculateReceipt(
        build({ contract: { salaryType: 'integral' }, salaries: [{ effectiveFrom: '2020-01-01', monthlySalaryCents: 1_000_000_000 }] })
      )

      expect(line(result, 'PROV_CESANTIAS')).toBeUndefined()
      expect(line(result, 'PROV_PRIMA')).toBeUndefined()
      expect(line(result, 'PROV_VACACIONES')).toBeDefined()
    })
  })

  describe('tipos de contrato', () => {
    it('aprendizaje: solo salud y ARL del empleador, sin deducciones ni provisiones ni transporte', () => {
      const result = calculateReceipt(build({ contract: { contractType: 'aprendizaje' } }))
      const codes = result.lines.map(l => l.conceptCode)

      expect(codes).toEqual(expect.arrayContaining(['SALARIO', 'SALUD_EMPLEADOR', 'ARL']))
      expect(codes).not.toEqual(expect.arrayContaining(['SALUD_EMPLEADO']))
      expect(codes).not.toContain('PENSION_EMPLEADOR')
      expect(codes).not.toContain('PROV_VACACIONES')
      expect(codes).not.toContain('AUXILIO_TRANSPORTE')
    })

    it('usa la tarifa ARL de la clase de riesgo del contrato', () => {
      const result = calculateReceipt(build({ contract: { arlRiskClass: 5 } }))

      expect(line(result, 'ARL')).toMatchObject({ rate: '6.96', description: 'ARL clase de riesgo 5' })
    })
  })

  describe('periodos parciales y quincenales', () => {
    it('quincena completa paga 15 días', () => {
      const result = calculateReceipt(build({ periodType: 'quincenal', periodStart: '2026-03-01', periodEnd: '2026-03-15' }))

      expect(line(result, 'SALARIO')).toMatchObject({ quantity: 15, amountCents: SALARY / 2 })
    })

    it('contrato que empieza a mitad de mes paga solo los días cubiertos', () => {
      const result = calculateReceipt(build({ contract: { startDate: '2026-03-16' } }))

      expect(line(result, 'SALARIO')?.quantity).toBe(16)
      expect(line(result, 'SALARIO')?.amountCents).toBe(Math.round((SALARY * 16) / 30))
    })

    it('febrero completo se ajusta a 30 días comerciales', () => {
      const result = calculateReceipt(build({ periodStart: '2026-02-01', periodEnd: '2026-02-28' }))

      expect(line(result, 'SALARIO')?.quantity).toBe(30)
    })

    it('lanza error si el contrato no cubre el periodo', () => {
      expect(() => calculateReceipt(build({ contract: { endDate: '2026-02-01' } }))).toThrow('Contract does not cover the period')
    })

    it('lanza error si no hay versión de salario vigente', () => {
      expect(() => calculateReceipt(build({ salaries: [{ effectiveFrom: '2027-01-01', monthlySalaryCents: SALARY }] }))).toThrow(
        'No salary version in effect'
      )
    })

    it('usa el último salario vigente cuando hay cambio a mitad de periodo', () => {
      const result = calculateReceipt(
        build({
          salaries: [
            { effectiveFrom: '2020-01-01', monthlySalaryCents: 150_000_000 },
            { effectiveFrom: '2026-03-16', monthlySalaryCents: 180_000_000 }
          ]
        })
      )

      expect(result.monthlySalaryCents).toBe(180_000_000)
      expect(line(result, 'SALARIO')?.amountCents).toBe(150_000_000 / 2 + 180_000_000 / 2)
    })

    it('ordena las versiones de salario aunque lleguen desordenadas', () => {
      const result = calculateReceipt(
        build({
          salaries: [
            { effectiveFrom: '2026-03-16', monthlySalaryCents: 180_000_000 },
            { effectiveFrom: '2020-01-01', monthlySalaryCents: 150_000_000 }
          ]
        })
      )

      expect(result.monthlySalaryCents).toBe(180_000_000)
    })
  })

  describe('ausencias', () => {
    it('licencia no remunerada descuenta días y no cotiza por ellos', () => {
      const result = calculateReceipt(build({ absences: [{ kind: 'unpaid', startDate: '2026-03-01', endDate: '2026-03-10' }] }))

      expect(result.daysUnpaid).toBe(10)
      expect(result.daysPaid).toBe(20)
      expect(line(result, 'SALARIO')?.quantity).toBe(20)
    })

    it('incapacidad se paga al porcentaje configurado', () => {
      const result = calculateReceipt(build({ absences: [{ kind: 'sick', startDate: '2026-03-01', endDate: '2026-03-03' }] }))

      expect(line(result, 'INCAPACIDAD')).toMatchObject({ quantity: 3, rate: '66.67' })
      expect(line(result, 'INCAPACIDAD')?.amountCents).toBe(Math.round((SALARY * 3 * 66.67) / 3000))
    })

    it('licencia de maternidad/paternidad se paga al 100 %', () => {
      const result = calculateReceipt(build({ absences: [{ kind: 'parental', startDate: '2026-03-01', endDate: '2026-03-10' }] }))

      expect(line(result, 'LICENCIA_PARENTAL')?.amountCents).toBe(66_666_667)
    })

    it('prioridad por día: no remunerada > incapacidad > parental', () => {
      const result = calculateReceipt(
        build({
          absences: [
            { kind: 'parental', startDate: '2026-03-01', endDate: '2026-03-05' },
            { kind: 'sick', startDate: '2026-03-01', endDate: '2026-03-05' },
            { kind: 'unpaid', startDate: '2026-03-01', endDate: '2026-03-02' }
          ]
        })
      )

      expect(result.daysUnpaid).toBe(2)
      expect(line(result, 'INCAPACIDAD')?.quantity).toBe(3)
      expect(line(result, 'LICENCIA_PARENTAL')).toBeUndefined()
    })

    it('todo el periodo sin remuneración: sin días cotizables, IBC 0 y sin aportes', () => {
      const result = calculateReceipt(build({ absences: [{ kind: 'unpaid', startDate: '2026-03-01', endDate: '2026-03-31' }] }))

      expect(result.daysPaid).toBe(0)
      expect(line(result, 'SALUD_EMPLEADO')).toBeUndefined()
      expect(line(result, 'SALARIO')?.amountCents).toBe(0)
    })
  })

  describe('conceptos del periodo', () => {
    it('hora extra diurna paga hora ordinaria + 25 %', () => {
      const result = calculateReceipt(build({ inputs: [{ id: 'i1', conceptType: 'hora_extra_diurna', hours: 10, amountCents: null }] }))

      expect(line(result, 'HORA_EXTRA_DIURNA')).toMatchObject({ rate: '125', inputId: 'i1', source: 'concepto' })
      expect(line(result, 'HORA_EXTRA_DIURNA')?.amountCents).toBe(10_416_666)
    })

    it('recargo nocturno paga solo el recargo (35 %)', () => {
      const result = calculateReceipt(build({ inputs: [{ id: 'i2', conceptType: 'recargo_nocturno', hours: 24, amountCents: null }] }))

      expect(line(result, 'RECARGO_NOCTURNO')?.amountCents).toBe(Math.round(((SALARY / 240) * 24 * 35) / 100))
    })

    it('bonificación salarial entra en el IBC; la no salarial no', () => {
      const salarial = calculateReceipt(build({ inputs: [{ id: 'b1', conceptType: 'bonificacion_salarial', hours: null, amountCents: 50_000_000 }] }))
      const noSalarial = calculateReceipt(
        build({ inputs: [{ id: 'b2', conceptType: 'bonificacion_no_salarial', hours: null, amountCents: 50_000_000 }] })
      )

      expect(line(salarial, 'SALUD_EMPLEADO')?.baseCents).toBe(SALARY + 50_000_000)
      expect(line(noSalarial, 'SALUD_EMPLEADO')?.baseCents).toBe(SALARY)
      expect(noSalarial.earnedCents).toBe(SALARY + 15_000_000 + 50_000_000)
    })

    it('libranza es una deducción que no altera la base de aportes', () => {
      const result = calculateReceipt(build({ inputs: [{ id: 'l1', conceptType: 'libranza', hours: null, amountCents: 10_000_000 }] }))

      expect(line(result, 'LIBRANZA')).toMatchObject({ lineType: 'deduccion', amountCents: 10_000_000 })
      expect(result.deductionsCents).toBe(16_000_000 + 10_000_000)
    })

    it('ignora conceptos desconocidos', () => {
      const result = calculateReceipt(build({ inputs: [{ id: 'x', conceptType: 'inexistente', hours: 1, amountCents: 1 }] }))

      expect(result.lines.some(l => l.inputId === 'x')).toBe(false)
    })
  })

  it('es determinista: mismos datos, mismo resultado', () => {
    expect(calculateReceipt(build())).toEqual(calculateReceipt(build()))
  })
})
