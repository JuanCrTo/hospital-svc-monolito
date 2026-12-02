import { ConflictException, ForbiddenException } from '@nestjs/common'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import {
  camelize,
  computeTrend,
  csvCell,
  daysBetween,
  dbCode,
  isoDate,
  rethrowDb,
  rowsOf,
  toIndicatorActor,
  trafficLight,
  validDate
} from './indicator.util'

describe('indicator.util', () => {
  describe('toIndicatorActor', () => {
    const ctx = (over: Partial<AuthContext>) =>
      ({ userId: 'u', tenantId: 't', facilityId: 'f', permissionsVersion: 1, isPlatformAdmin: false, ...over }) as AuthContext

    it('devuelve el actor con hospital y sede', () => {
      expect(toIndicatorActor(ctx({}))).toEqual({ userId: 'u', tenantId: 't', facilityId: 'f' })
    })

    it.each([
      ['hospital', { tenantId: null }],
      ['sede', { facilityId: null }]
    ])('rechaza con 403 si falta %s', (_n, over) => {
      expect(() => toIndicatorActor(ctx(over))).toThrow(ForbiddenException)
    })
  })

  describe('trafficLight (semáforo)', () => {
    it.each([
      ['higher', 95, 90, 80, 'green'],
      ['higher', 90, 90, 80, 'green'],
      ['higher', 85, 90, 80, 'yellow'],
      ['higher', 80, 90, 80, 'yellow'],
      ['higher', 79.99, 90, 80, 'red'],
      ['lower', 5, 10, 20, 'green'],
      ['lower', 10, 10, 20, 'green'],
      ['lower', 15, 10, 20, 'yellow'],
      ['lower', 20, 10, 20, 'yellow'],
      ['lower', 21, 10, 20, 'red']
    ] as const)('%s: valor %p (verde %p, amarillo %p) -> %s', (direction, value, green, yellow, expected) => {
      expect(trafficLight(direction, value, green, yellow)).toBe(expected)
    })

    it('sin valor o NaN = no_data (tiene prioridad)', () => {
      expect(trafficLight('higher', null, null, null)).toBe('no_data')
      expect(trafficLight('higher', Number.NaN, 1, 1)).toBe('no_data')
    })

    it('sin metas = no_target', () => {
      expect(trafficLight('higher', 5, null, 3)).toBe('no_target')
      expect(trafficLight('lower', 5, 3, null)).toBe('no_target')
    })
  })

  describe('computeTrend', () => {
    it('con menos de 2 puntos no hay datos suficientes', () => {
      expect(computeTrend([null, 5, null], 'higher')).toEqual({ points: 1, first: 5, last: 5, delta: null, slope: null, trend: 'insufficient_data' })
      expect(computeTrend([], 'higher').points).toBe(0)
    })

    it('serie creciente mejora si mayor es mejor y empeora si menor es mejor', () => {
      expect(computeTrend([1, 2, 3], 'higher')).toMatchObject({ slope: 1, delta: 2, trend: 'improving' })
      expect(computeTrend([1, 2, 3], 'lower').trend).toBe('worsening')
    })

    it('serie decreciente mejora si menor es mejor', () => {
      expect(computeTrend([9, 6, 3], 'lower')).toMatchObject({ slope: -3, trend: 'improving' })
    })

    it('serie constante es estable', () => {
      expect(computeTrend([4, 4, 4], 'higher').trend).toBe('stable')
    })

    it('ignora los puntos sin valor', () => {
      expect(computeTrend([1, null, 3], 'higher')).toMatchObject({ points: 2, first: 1, last: 3 })
    })
  })

  describe('camelize', () => {
    it('convierte snake_case y numeriza solo las columnas indicadas', () => {
      expect(camelize({ total_value: '12.5', facility_id: 'f', empty_value: null }, ['totalValue', 'emptyValue'])).toEqual({
        totalValue: 12.5,
        facilityId: 'f',
        emptyValue: null
      })
    })
  })

  describe('isoDate', () => {
    it('formatea fechas locales y recorta textos', () => {
      expect(isoDate(new Date(2026, 0, 5))).toBe('2026-01-05')
      expect(isoDate('2026-03-01T10:00:00Z')).toBe('2026-03-01')
      expect(isoDate(null)).toBeNull()
      expect(isoDate(undefined)).toBeNull()
    })
  })

  describe('rowsOf', () => {
    it('desenvuelve [filas, n] y deja pasar listas de filas', () => {
      expect(rowsOf([[{ a: 1 }], 1])).toEqual([{ a: 1 }])
      expect(rowsOf([{ a: 1 }])).toEqual([{ a: 1 }])
    })
  })

  describe('errores de base de datos', () => {
    it.each([['23505'], ['23514'], ['23503']])('rethrowDb traduce %s a 409', code => {
      expect(() => rethrowDb({ driverError: { code } })).toThrow(ConflictException)
    })

    it('rethrowDb relanza lo desconocido tal cual', () => {
      const error = new Error('boom')

      expect(() => rethrowDb(error)).toThrow(error)
    })

    it('dbCode lee driverError.code o code', () => {
      expect(dbCode({ driverError: { code: 'A' } })).toBe('A')
      expect(dbCode({ code: 'B' })).toBe('B')
    })
  })

  describe('fechas', () => {
    it('daysBetween es inclusivo', () => {
      expect(daysBetween('2026-01-01', '2026-01-01')).toBe(1)
      expect(daysBetween('2026-01-01', '2026-01-31')).toBe(31)
    })

    it.each([
      ['2026-02-28', true],
      ['2026-02-30', false],
      ['2026-2-3', false],
      ['abc', false]
    ])('validDate(%p) = %p', (value, expected) => {
      expect(validDate(value)).toBe(expected)
    })
  })

  describe('csvCell (anti inyección de fórmulas)', () => {
    it.each([
      ['=SUM(A1)', "'=SUM(A1)"],
      ['+1', "'+1"],
      ['@cmd', "'@cmd"],
      ['-2+3', "'-2+3"],
      ['normal', 'normal'],
      ['a,b', '"a,b"'],
      ['di "hola"', '"di ""hola"""'],
      [null, '']
    ])('%p -> %p', (value, expected) => {
      expect(csvCell(value)).toBe(expected)
    })

    it('un número negativo (no texto) no se neutraliza', () => {
      expect(csvCell(-5)).toBe('-5')
    })
  })
})
