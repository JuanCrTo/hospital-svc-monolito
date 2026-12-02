import { ForbiddenException } from '@nestjs/common'
import { EntityManager } from 'typeorm'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { camelize, csvCell, nextNumber, returned, toPurchasingActor } from './purchasing.util'

describe('purchasing.util', () => {
  it('toPurchasingActor exige hospital y sede', () => {
    const ctx = { userId: 'u', tenantId: 't', facilityId: 'f' } as AuthContext

    expect(toPurchasingActor(ctx)).toEqual({ userId: 'u', tenantId: 't', facilityId: 'f' })
    expect(() => toPurchasingActor({ ...ctx, tenantId: null })).toThrow(ForbiddenException)
    expect(() => toPurchasingActor({ ...ctx, facilityId: null })).toThrow(ForbiddenException)
  })

  describe('nextNumber', () => {
    it('forma prefijo + consecutivo con relleno de ceros', async () => {
      const manager = { query: jest.fn().mockResolvedValue([{ last_value: '42' }]) }

      await expect(nextNumber(manager as unknown as EntityManager, 't1', ['purchase_order', 'OC'])).resolves.toBe('OC-000042')
      expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT'), ['t1', 'purchase_order'])
    })
  })

  describe('camelize', () => {
    it('convierte nombres, numeriza columnas indicadas y recorta fechas *_date/*_on', () => {
      const row = { order_date: new Date('2026-03-04T10:00:00Z'), created_at: new Date('2026-03-04T10:00:00Z'), total_amount: '10.50', note: 'x' }

      const out = camelize<Record<string, unknown>>(row, ['totalAmount'])

      expect(out.orderDate).toBe('2026-03-04')
      expect(out.createdAt).toEqual(new Date('2026-03-04T10:00:00Z'))
      expect(out.totalAmount).toBe(10.5)
      expect(out.note).toBe('x')
    })
  })

  it('csvCell neutraliza fórmulas y escapa separadores', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell('a\nb')).toBe('"a\nb"')
    expect(csvCell(undefined)).toBe('')
  })

  it('returned desenvuelve [filas, afectadas]', () => {
    expect(returned([[{ a: 1 }], 1])).toEqual([{ a: 1 }])
    expect(returned([{ a: 1 }])).toEqual([{ a: 1 }])
  })
})
