import { GoneException, NotFoundException } from '@nestjs/common'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { UserController } from './user.controller'
import { UserService } from './user.service'

describe('UserController', () => {
  const ctx = { userId: 'actor', tenantId: 't1' } as AuthContext
  let service: Record<string, jest.Mock>
  let controller: UserController

  beforeEach(() => {
    service = {
      createForTenant: jest.fn(),
      findByIdForTenant: jest.fn(),
      findByEmailForTenant: jest.fn(),
      findAllForTenant: jest.fn(),
      sendPasswordResetLinkForTenant: jest.fn(),
      deleteForTenant: jest.fn()
    }
    controller = new UserController(service as unknown as UserService)
  })

  it('createUser crea siempre en el hospital del token', async () => {
    service.createForTenant.mockResolvedValue({ email: 'a@b.co' })

    await expect(controller.createUser(ctx, { email: 'a@b.co' } as never)).resolves.toEqual({ email: 'a@b.co' })
    expect(service.createForTenant).toHaveBeenCalledWith({ email: 'a@b.co' }, 't1')
  })

  describe('findUserById', () => {
    it('devuelve el usuario', async () => {
      service.findByIdForTenant.mockResolvedValue({ email: 'a@b.co' })

      await expect(controller.findUserById(ctx, 'id1')).resolves.toEqual({ email: 'a@b.co' })
    })

    it('responde 404 si no pertenece al hospital', async () => {
      service.findByIdForTenant.mockResolvedValue(null)

      await expect(controller.findUserById(ctx, 'id1')).rejects.toBeInstanceOf(NotFoundException)
    })
  })

  describe('findAll', () => {
    it('sin email lista los usuarios del hospital', async () => {
      service.findAllForTenant.mockResolvedValue([{ id: '1' }])

      await expect(controller.findAll(ctx)).resolves.toEqual([{ id: '1' }])
    })

    it('con email busca por correo dentro del hospital', async () => {
      service.findByEmailForTenant.mockResolvedValue({ email: 'a@b.co' })

      await expect(controller.findAll(ctx, 'a@b.co')).resolves.toEqual({ email: 'a@b.co' })
      expect(service.findByEmailForTenant).toHaveBeenCalledWith('a@b.co', 't1')
    })

    it('con email inexistente responde 404 con el correo en el mensaje', async () => {
      service.findByEmailForTenant.mockResolvedValue(null)

      await expect(controller.findAll(ctx, 'x@y.co')).rejects.toThrow('x@y.co')
    })
  })

  describe('sendPasswordResetLink', () => {
    it('pasa el actor al servicio', async () => {
      service.sendPasswordResetLinkForTenant.mockResolvedValue({ sent: true })

      await controller.sendPasswordResetLink(ctx, 'id1')

      expect(service.sendPasswordResetLinkForTenant).toHaveBeenCalledWith('id1', 't1', 'actor')
    })

    it('responde 404 si el servicio no encuentra al usuario', async () => {
      service.sendPasswordResetLinkForTenant.mockResolvedValue(null)

      await expect(controller.sendPasswordResetLink(ctx, 'id1')).rejects.toBeInstanceOf(NotFoundException)
    })
  })

  it('updatePassword está obsoleto y responde 410', () => {
    expect(() => controller.updatePassword()).toThrow(GoneException)
  })

  describe('deleteById', () => {
    it('elimina la membresía', async () => {
      service.deleteForTenant.mockResolvedValue(true)

      await expect(controller.deleteById(ctx, 'id1')).resolves.toBeUndefined()
      expect(service.deleteForTenant).toHaveBeenCalledWith('id1', 't1', 'actor')
    })

    it('responde 404 si no era miembro', async () => {
      service.deleteForTenant.mockResolvedValue(false)

      await expect(controller.deleteById(ctx, 'id1')).rejects.toBeInstanceOf(NotFoundException)
    })
  })
})
