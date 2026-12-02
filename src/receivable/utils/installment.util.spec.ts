import { BadRequestException } from '@nestjs/common'
import { addPeriod, bucketFor, buildEqualInstallments, csvCell, daysBetween, fromCents, toCents } from './installment.util'

describe('installment.util (cartera)', () => {
  describe('bucketFor (edades de cartera)', () => {
    it.each([
      [-5, 'current'],
      [0, 'current'],
      [1, 'd1_30'],
      [30, 'd1_30'],
      [31, 'd31_60'],
      [60, 'd31_60'],
      [61, 'd61_90'],
      [90, 'd61_90'],
      [91, 'd91_180'],
      [180, 'd91_180'],
      [181, 'd181_360'],
      [360, 'd181_360'],
      [361, 'over_360'],
      [5000, 'over_360']
    ])('%p días vencidos -> %s', (days, bucket) => {
      expect(bucketFor(days)).toBe(bucket)
    })
  })

  describe('addPeriod', () => {
    it('semanal y quincenal suman 7 y 14 días', () => {
      expect(addPeriod('2026-01-01', 'weekly', 2)).toBe('2026-01-15')
      expect(addPeriod('2026-01-01', 'biweekly', 1)).toBe('2026-01-15')
    })

    it('mensual conserva el día', () => {
      expect(addPeriod('2026-01-15', 'monthly', 1)).toBe('2026-02-15')
    })

    it('mensual ajusta al último día del mes (31 de enero + 1 mes)', () => {
      expect(addPeriod('2026-01-31', 'monthly', 1)).toBe('2026-02-28')
      expect(addPeriod('2028-01-31', 'monthly', 1)).toBe('2028-02-29')
    })

    it('mensual cruza de año', () => {
      expect(addPeriod('2026-11-30', 'monthly', 3)).toBe('2027-02-28')
    })
  })

  describe('buildEqualInstallments', () => {
    it('reparte en cuotas iguales y la última absorbe el redondeo', () => {
      const plan = buildEqualInstallments(100_00, 3, '2026-01-31', 'monthly')

      expect(plan.map(p => p.amountCents)).toEqual([3333, 3333, 3334])
      expect(plan.map(p => p.amountCents).reduce((a, b) => a + b, 0)).toBe(10_000)
      expect(plan.map(p => p.dueDate)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31'])
      expect(plan.map(p => p.number)).toEqual([1, 2, 3])
    })

    it('una sola cuota por el total', () => {
      expect(buildEqualInstallments(5000, 1, '2026-01-01', 'weekly')).toEqual([{ number: 1, dueDate: '2026-01-01', amountCents: 5000 }])
    })

    it.each([[0], [-1]])('rechaza %p cuotas', count => {
      expect(() => buildEqualInstallments(1000, count, '2026-01-01', 'weekly')).toThrow(BadRequestException)
    })

    it('rechaza montos demasiado pequeños para el número de cuotas', () => {
      expect(() => buildEqualInstallments(2, 3, '2026-01-01', 'weekly')).toThrow('too small')
    })
  })

  describe('utilidades', () => {
    it('toCents/fromCents', () => {
      expect(toCents('10.05')).toBe(1005)
      expect(toCents(null)).toBe(0)
      expect(fromCents(1005)).toBe(10.05)
    })

    it('daysBetween (b - a)', () => {
      expect(daysBetween('2026-01-01', '2026-01-11')).toBe(10)
      expect(daysBetween('2026-01-11', '2026-01-01')).toBe(-10)
    })

    it('csvCell escapa comas, comillas, punto y coma y saltos de línea', () => {
      expect(csvCell('a;b')).toBe('"a;b"')
      expect(csvCell('x"y')).toBe('"x""y"')
      expect(csvCell(null)).toBe('')
      expect(csvCell(5)).toBe('5')
    })
  })
})
