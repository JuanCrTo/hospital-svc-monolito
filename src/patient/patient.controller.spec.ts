import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { PatientController } from './patient.controller'

describe('PatientController', () => {
  const ctx = { userId: 'u1', tenantId: 't1' } as AuthContext
  let service: Record<string, jest.Mock>
  let controller: PatientController

  beforeEach(() => {
    service = { register: jest.fn(), findAll: jest.fn(), findById: jest.fn(), update: jest.fn() }
    controller = new PatientController(service as never)
  })

  it('register usa el hospital del token', async () => {
    service.register.mockResolvedValue({ id: 'p1' })

    await expect(controller.register(ctx, { identification: '1' } as never)).resolves.toEqual({ id: 'p1' })
    expect(service.register).toHaveBeenCalledWith({ identification: '1' }, 't1')
  })

  it('findAll convierte la edad a número y pasa los filtros', async () => {
    await controller.findAll(ctx, '123', '30', 'Ana', 'Pérez')

    expect(service.findAll).toHaveBeenCalledWith('t1', { identification: '123', age: 30, firstname: 'Ana', lastname: 'Pérez' })
  })

  it('findAll deja la edad indefinida si no se envía', async () => {
    await controller.findAll(ctx)

    expect(service.findAll).toHaveBeenCalledWith('t1', { identification: undefined, age: undefined, firstname: undefined, lastname: undefined })
  })

  it('findById y update limitan por hospital', async () => {
    await controller.findById(ctx, 'p1')
    await controller.update(ctx, 'p1', { firstname: 'Ana' } as never)

    expect(service.findById).toHaveBeenCalledWith('p1', 't1')
    expect(service.update).toHaveBeenCalledWith('p1', 't1', { firstname: 'Ana' })
  })
})
