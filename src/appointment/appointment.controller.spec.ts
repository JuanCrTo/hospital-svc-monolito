import { ForbiddenException } from '@nestjs/common'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { AppointmentController } from './appointment.controller'

describe('AppointmentController', () => {
  const ctx = { userId: 'u1', tenantId: 't1', facilityId: 'f1' } as AuthContext
  let service: Record<string, jest.Mock>
  let careAccess: { hasPermission: jest.Mock }
  let controller: AppointmentController

  beforeEach(() => {
    service = {
      createAppointment: jest.fn(),
      findById: jest.fn(),
      cancel: jest.fn(),
      checkIn: jest.fn(),
      complete: jest.fn(),
      markNoShow: jest.fn(),
      reschedule: jest.fn()
    }
    careAccess = { hasPermission: jest.fn() }
    controller = new AppointmentController(service as never, careAccess as never, {} as never)
  })

  it('create toma hospital, sede y usuario del token', async () => {
    service.createAppointment.mockResolvedValue({ id: 'a1' })

    await expect(controller.create(ctx, { reason: 'x' } as never)).resolves.toEqual({ id: 'a1' })
    expect(service.createAppointment).toHaveBeenCalledWith({ reason: 'x' }, 't1', 'f1', 'u1')
  })

  it.each([
    ['cancel', (c: AppointmentController) => c.cancel(ctx, 'a1', { reason: 'r' } as never), 'cancel'],
    ['check-in', (c: AppointmentController) => c.checkIn(ctx, 'a1'), 'checkIn'],
    ['complete', (c: AppointmentController) => c.complete(ctx, 'a1'), 'complete'],
    ['no-show', (c: AppointmentController) => c.noShow(ctx, 'a1'), 'markNoShow'],
    ['reschedule', (c: AppointmentController) => c.reschedule(ctx, 'a1', {} as never), 'reschedule']
  ])('%s delega al servicio con el contexto del token', async (_n, call, method) => {
    service[method].mockResolvedValue({ id: 'a1' })

    await expect(call(controller)).resolves.toEqual({ id: 'a1' })

    expect(service[method].mock.calls[0]).toEqual(expect.arrayContaining(['t1', 'f1', 'u1']))
  })

  describe('assertCanManageSchedule (agenda de otro profesional)', () => {
    const assertCanManage = (providerUserId: string) =>
      (controller as unknown as { assertCanManageSchedule(c: AuthContext, p: string): Promise<void> }).assertCanManageSchedule(ctx, providerUserId)

    it('permite gestionar la agenda propia sin consultar permisos', async () => {
      await expect(assertCanManage('u1')).resolves.toBeUndefined()
      expect(careAccess.hasPermission).not.toHaveBeenCalled()
    })

    it('exige appointment:manage para la agenda de otro', async () => {
      careAccess.hasPermission.mockResolvedValue(false)

      await expect(assertCanManage('otro')).rejects.toBeInstanceOf(ForbiddenException)
    })

    it('permite gestionar la agenda de otro con el permiso', async () => {
      careAccess.hasPermission.mockResolvedValue(true)

      await expect(assertCanManage('otro')).resolves.toBeUndefined()
    })
  })
})
