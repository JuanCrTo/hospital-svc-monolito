import { BadRequestException } from '@nestjs/common'
import { EntityManager } from 'typeorm'
import { assertDate, daysBetween, facilityTimezone, lockEmployees, rowsOf } from './shift.util'

describe('shift.util', () => {
  describe('rowsOf', () => {
    it('devuelve las filas tal cual en un SELECT', () => {
      expect(rowsOf([{ a: 1 }, { a: 2 }])).toEqual([{ a: 1 }, { a: 2 }])
    })

    it('desenvuelve el formato [filas, cantidad] de UPDATE/DELETE ... RETURNING', () => {
      expect(rowsOf([[{ a: 1 }], 1])).toEqual([{ a: 1 }])
    })

    it('no confunde un SELECT de dos filas con el formato [filas, cantidad]', () => {
      expect(rowsOf([{ a: 1 }, { a: 2 }])).toHaveLength(2)
    })
  })

  describe('assertDate', () => {
    it('devuelve la fecha válida', () => {
      expect(assertDate('2026-02-28', 'date')).toBe('2026-02-28')
    })

    it.each(['2026-02-30', '2026-13-01', '26-01-01', '2026-1-1', 'hoy', ''])('rechaza %p con 400', value => {
      expect(() => assertDate(value, 'date')).toThrow(BadRequestException)
    })

    it('nombra el campo en el mensaje', () => {
      expect(() => assertDate('x', 'from')).toThrow('from must be a valid date')
    })

    it('acepta el 29 de febrero solo en año bisiesto', () => {
      expect(assertDate('2028-02-29', 'd')).toBe('2028-02-29')
      expect(() => assertDate('2027-02-29', 'd')).toThrow(BadRequestException)
    })
  })

  describe('daysBetween', () => {
    it('cuenta días de calendario', () => {
      expect(daysBetween('2026-03-01', '2026-03-31')).toBe(30)
      expect(daysBetween('2026-03-01', '2026-03-01')).toBe(0)
    })

    it('es negativo si el orden está invertido', () => {
      expect(daysBetween('2026-03-02', '2026-03-01')).toBe(-1)
    })
  })

  describe('lockEmployees', () => {
    it('bloquea sin duplicados y en orden estable (evita interbloqueos)', async () => {
      const manager = { query: jest.fn().mockResolvedValue([]) }

      await lockEmployees(manager as unknown as EntityManager, ['b', 'a', 'b', 'c'])

      expect(manager.query.mock.calls.map(call => call[1][0])).toEqual(['a', 'b', 'c'])
    })
  })

  describe('facilityTimezone', () => {
    it('devuelve la zona horaria de la sede', async () => {
      const manager = { query: jest.fn().mockResolvedValue([{ timezone: 'America/Bogota' }]) }

      await expect(facilityTimezone(manager as unknown as EntityManager, 't', 'f')).resolves.toBe('America/Bogota')
      expect(manager.query).toHaveBeenCalledWith(expect.any(String), ['f', 't'])
    })

    it('devuelve null si la sede no pertenece al hospital', async () => {
      const manager = { query: jest.fn().mockResolvedValue([]) }

      await expect(facilityTimezone(manager as unknown as EntityManager, 't', 'f')).resolves.toBeNull()
    })
  })
})
