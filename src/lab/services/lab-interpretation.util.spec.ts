import { LabReferenceRange } from '../model/lab-reference-range.entity'
import { ageInYears, formatRange, interpretValue, selectRange } from './lab-interpretation.util'

const range = (over: Partial<LabReferenceRange> = {}): LabReferenceRange =>
  ({
    sex: null,
    ageMinYears: null,
    ageMaxYears: null,
    minValue: 10,
    maxValue: 20,
    criticalLow: null,
    criticalHigh: null,
    ...over
  }) as LabReferenceRange

describe('lab-interpretation.util', () => {
  describe('ageInYears', () => {
    const at = new Date('2026-06-15T12:00:00Z')

    it.each([
      ['2000-06-15', 26],
      ['2000-06-16', 25],
      ['2000-07-01', 25],
      ['2026-06-15', 0]
    ])('nacido el %s tiene %p años el 2026-06-15', (birth, age) => {
      expect(ageInYears(birth, at)).toBe(age)
    })

    it.each([[null], [undefined], [''], ['no-fecha']])('devuelve null para %p', birth => {
      expect(ageInYears(birth as never, at)).toBeNull()
    })
  })

  describe('selectRange', () => {
    const general = range({ minValue: 1 })
    const bySex = range({ sex: 'F' as never, minValue: 2 })
    const byAge = range({ ageMinYears: 18, ageMaxYears: 65, minValue: 3 })
    const both = range({ sex: 'F' as never, ageMinYears: 18, ageMaxYears: 65, minValue: 4 })

    it('prefiere el rango más específico (sexo y edad)', () => {
      expect(selectRange([general, bySex, byAge, both], 'F' as never, 30)).toBe(both)
    })

    it('prefiere sexo sobre edad', () => {
      expect(selectRange([general, byAge, bySex], 'F' as never, 30)).toBe(bySex)
    })

    it('descarta rangos de otro sexo', () => {
      expect(selectRange([bySex, general], 'M' as never, 30)).toBe(general)
    })

    it('descarta rangos de edad si la edad es desconocida o está fuera de límites', () => {
      expect(selectRange([byAge, general], null, null)).toBe(general)
      expect(selectRange([byAge, general], null, 17)).toBe(general)
      expect(selectRange([byAge, general], null, 66)).toBe(general)
    })

    it('incluye los límites de edad', () => {
      expect(selectRange([byAge], null, 18)).toBe(byAge)
      expect(selectRange([byAge], null, 65)).toBe(byAge)
    })

    it('devuelve null si ninguno aplica', () => {
      expect(selectRange([bySex], 'M' as never, 30)).toBeNull()
      expect(selectRange([], null, null)).toBeNull()
    })
  })

  describe('interpretValue', () => {
    it.each([
      ['15', 'normal'],
      ['10', 'normal'],
      ['20', 'normal'],
      ['9.99', 'abnormal'],
      ['20.01', 'abnormal'],
      ['15,5', 'normal'],
      [' 25 ', 'abnormal'],
      ['positivo', 'unknown']
    ])('valor %p con rango 10-20 -> %s', (value, expected) => {
      expect(interpretValue(value, range())).toBe(expected)
    })

    // BUG CONOCIDO (producción): Number('') === 0 es finito, así que un resultado vacío se interpreta como 0
    // (anormal o incluso crítico) en lugar de 'unknown'. Ver lab-interpretation.util.ts:31.
    it.failing('un resultado vacío debería ser unknown (hoy se interpreta como 0)', () => {
      expect(interpretValue('', range())).toBe('unknown')
      expect(interpretValue('   ', range({ criticalLow: 5 }))).toBe('unknown')
    })

    it('sin rango = unknown', () => {
      expect(interpretValue('5', null)).toBe('unknown')
    })

    it('valores críticos (inclusive los límites) tienen prioridad sobre anormal', () => {
      const critical = range({ criticalLow: 5, criticalHigh: 30 })

      expect(interpretValue('5', critical)).toBe('critical')
      expect(interpretValue('4', critical)).toBe('critical')
      expect(interpretValue('30', critical)).toBe('critical')
      expect(interpretValue('6', critical)).toBe('abnormal')
      expect(interpretValue('29', critical)).toBe('abnormal')
    })

    it('rango sin mínimo ni máximo = unknown (salvo crítico)', () => {
      expect(interpretValue('5', range({ minValue: null, maxValue: null }))).toBe('unknown')
      expect(interpretValue('5', range({ minValue: null, maxValue: null, criticalLow: 6 }))).toBe('critical')
    })

    it('rango abierto solo por un lado', () => {
      expect(interpretValue('100', range({ minValue: 10, maxValue: null }))).toBe('normal')
      expect(interpretValue('1', range({ minValue: null, maxValue: 20 }))).toBe('normal')
    })
  })

  describe('formatRange', () => {
    it.each([
      [range(), '10 - 20'],
      [range({ minValue: null }), '<= 20'],
      [range({ maxValue: null }), '>= 10'],
      [range({ minValue: null, maxValue: null }), undefined],
      [null, undefined]
    ])('formatea %#', (r, expected) => {
      expect(formatRange(r)).toBe(expected)
    })
  })
})
