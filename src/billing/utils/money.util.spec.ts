import { BadRequestException } from '@nestjs/common'
import { computeLine, fromCents, sumTotals, toCents } from './money.util'

describe('billing money.util', () => {
  describe('toCents / fromCents', () => {
    it.each([
      [10.1, 1010],
      [0.07, 7],
      [null, 0],
      [undefined, 0]
    ])('toCents(%p) = %p', (value, cents) => {
      expect(toCents(value)).toBe(cents)
    })

    it('fromCents convierte y redondea a centavo', () => {
      expect(fromCents(1234)).toBe(12.34)
      expect(fromCents(12.6)).toBe(0.13)
    })
  })

  describe('computeLine', () => {
    const base = { serviceCode: 'S1', quantity: 3, unitPrice: 100 }

    it('calcula subtotal, descuento, impuesto y total', () => {
      expect(computeLine({ ...base, discount: 50, taxRate: 19 } as never)).toEqual({
        subtotalCents: 30_000,
        discountCents: 5_000,
        taxCents: 4_750,
        totalCents: 29_750
      })
    })

    it('sin descuento ni impuesto el total es el subtotal', () => {
      expect(computeLine(base as never)).toEqual({ subtotalCents: 30_000, discountCents: 0, taxCents: 0, totalCents: 30_000 })
    })

    it('rechaza un descuento mayor al subtotal con 400', () => {
      expect(() => computeLine({ ...base, discount: 300.01 } as never)).toThrow(BadRequestException)
    })

    it('acepta un descuento igual al subtotal (línea gratuita)', () => {
      expect(computeLine({ ...base, discount: 300, taxRate: 19 } as never).totalCents).toBe(0)
    })
  })

  describe('sumTotals', () => {
    it('suma las líneas y devuelve valores en unidades monetarias', () => {
      const totals = sumTotals([
        { subtotalCents: 1000, discountCents: 100, taxCents: 171, totalCents: 1071 },
        { subtotalCents: 2000, discountCents: 0, taxCents: 0, totalCents: 2000 }
      ])

      expect(totals).toEqual({ subtotal: 30, discountTotal: 1, taxTotal: 1.71, total: 30.71 })
    })

    it('lista vacía = ceros', () => {
      expect(sumTotals([])).toEqual({ subtotal: 0, discountTotal: 0, taxTotal: 0, total: 0 })
    })
  })
})
