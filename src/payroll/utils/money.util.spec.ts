import { applyRate, fromCents, proportion, rateToScaled, toCents } from './money.util'

describe('money.util (nómina)', () => {
  describe('toCents / fromCents', () => {
    it.each([
      ['1.10', 110],
      [0.1 + 0.2, 30],
      ['1300000', 130_000_000],
      [0, 0]
    ])('convierte %p a %p centavos sin ruido de coma flotante', (value, cents) => {
      expect(toCents(value)).toBe(cents)
    })

    it('formatea centavos con dos decimales', () => {
      expect(fromCents(123_456)).toBe('1234.56')
      expect(fromCents(5)).toBe('0.05')
    })
  })

  describe('rateToScaled', () => {
    it('escala la tasa a enteros x10000', () => {
      expect(rateToScaled('4.0000')).toBe(40_000n)
      expect(rateToScaled(8.5)).toBe(85_000n)
    })
  })

  describe('applyRate', () => {
    it('aplica un porcentaje', () => {
      expect(applyRate(1_000_000, 4)).toBe(40_000)
    })

    it('redondea half-up al centavo', () => {
      expect(applyRate(10, 5)).toBe(1) // 0,5 -> 1
      expect(applyRate(9, 5)).toBe(0) // 0,45 -> 0
      expect(applyRate(11, 5)).toBe(1) // 0,55 -> 1
    })

    it('redondea los negativos simétricamente (alejándose de cero)', () => {
      expect(applyRate(-10, 5)).toBe(-1)
    })

    it('devuelve 0 con tasa 0', () => {
      expect(applyRate(999_999, 0)).toBe(0)
    })
  })

  describe('proportion', () => {
    it('calcula proporciones exactas', () => {
      expect(proportion(3_000_000, 15, 30)).toBe(1_500_000)
    })

    it('admite numerador con decimales (centésimas)', () => {
      expect(proportion(3_000_000, 7.5, 30)).toBe(750_000)
    })

    it('redondea half-up', () => {
      expect(proportion(100, 1, 3)).toBe(33)
      expect(proportion(100, 2, 3)).toBe(67)
    })

    it('devuelve 0 cuando el numerador es 0', () => {
      expect(proportion(1_000_000, 0, 30)).toBe(0)
    })
  })
})
