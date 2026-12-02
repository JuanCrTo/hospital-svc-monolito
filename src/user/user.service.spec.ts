import { ConflictException, ForbiddenException } from '@nestjs/common'
import { UserService } from './user.service'

const UUID = '3f2b8c1e-5d4a-4e6f-8a9b-0c1d2e3f4a5b'
const OTHER = '4f2b8c1e-5d4a-4e6f-8a9b-0c1d2e3f4a5c'

describe('UserService', () => {
  let users: { findOne: jest.Mock; find: jest.Mock; create: jest.Mock; save: jest.Mock; delete: jest.Mock; manager: { transaction: jest.Mock } }
  let memberships: { findOne: jest.Mock; find: jest.Mock; create: jest.Mock; save: jest.Mock; createQueryBuilder: jest.Mock }
  let patients: { create: jest.Mock; findByUserId: jest.Mock }
  let email: { sendEmailWelcome: jest.Mock }
  let audit: { audited: jest.Mock }
  let passwordReset: { request: jest.Mock }
  let service: UserService
  let update: { set: jest.Mock; where: jest.Mock; execute: jest.Mock }

  beforeEach(() => {
    users = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn(x => x),
      save: jest.fn(async x => ({ id: UUID, ...x })),
      delete: jest.fn(),
      manager: { transaction: jest.fn() }
    }
    update = { set: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), execute: jest.fn() }
    memberships = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn(x => x),
      save: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue({ update: jest.fn().mockReturnValue(update) })
    }
    patients = { create: jest.fn(), findByUserId: jest.fn() }
    email = { sendEmailWelcome: jest.fn() }
    audit = { audited: jest.fn() }
    passwordReset = { request: jest.fn().mockResolvedValue({ expiresAt: new Date('2026-01-01') }) }
    service = new UserService(
      users as never,
      memberships as never,
      {} as never,
      patients as never,
      email as never,
      audit as never,
      passwordReset as never
    )
  })

  describe('createRaw', () => {
    it('rechaza correos ya registrados con 409', async () => {
      users.findOne.mockResolvedValue({ id: 'x' })

      await expect(service.createRaw({ email: 'a@b.co', password: 'Pw1!aaaa', role: 'staff' } as never)).rejects.toBeInstanceOf(ConflictException)
      expect(users.save).not.toHaveBeenCalled()
    })

    it('guarda un hash de la contraseña, nunca la contraseña en claro', async () => {
      users.findOne.mockResolvedValue(null)

      const id = await service.createRaw({ email: 'a@b.co', password: 'Pw1!aaaa', role: 'staff' } as never)

      const created = users.create.mock.calls[0][0]
      expect(id).toBe(UUID)
      expect(created.passwordHash).toEqual(expect.any(String))
      expect(created.passwordHash).not.toContain('Pw1!aaaa')
    })
  })

  describe('createForTenant', () => {
    const dto = { email: 'a@b.co', password: 'Pw1!aaaa', role: 'staff' }

    it('crea usuario y membresía y envía la bienvenida', async () => {
      users.findOne.mockResolvedValue(null)

      const result = await service.createForTenant(dto as never, 't1')

      expect(memberships.create).toHaveBeenCalledWith({ userId: UUID, tenantId: 't1' })
      expect(email.sendEmailWelcome).toHaveBeenCalledWith(UUID, 't1')
      expect(result).toBeDefined()
    })

    it('compensa borrando el usuario si falla la membresía', async () => {
      users.findOne.mockResolvedValue(null)
      memberships.save.mockRejectedValue(new Error('db down'))

      await expect(service.createForTenant(dto as never, 't1')).rejects.toThrow('db down')

      expect(users.delete).toHaveBeenCalledWith(UUID)
      expect(email.sendEmailWelcome).not.toHaveBeenCalled()
    })

    it('crea también el paciente cuando el rol es patient', async () => {
      users.findOne.mockResolvedValue(null)
      const patientDetails = { identification: '1' }

      await service.createForTenant({ ...dto, role: 'patient', patientDetails } as never, 't1')

      expect(patients.create).toHaveBeenCalledWith(patientDetails, 't1', UUID)
    })
  })

  describe('consultas con alcance de hospital', () => {
    it('findByIdForTenant devuelve null si el id no es un UUID válido (sin consultar la BD)', async () => {
      await expect(service.findByIdForTenant('no-uuid', 't1')).resolves.toBeNull()
      expect(memberships.findOne).not.toHaveBeenCalled()
    })

    it('findByIdForTenant devuelve null si no es miembro activo del hospital', async () => {
      memberships.findOne.mockResolvedValue(null)

      await expect(service.findByIdForTenant(UUID, 't1')).resolves.toBeNull()
      expect(memberships.findOne).toHaveBeenCalledWith({ where: { userId: UUID, tenantId: 't1', status: 'active' } })
    })

    it('findAllForTenant devuelve [] sin consultar usuarios si no hay membresías', async () => {
      memberships.find.mockResolvedValue([])

      await expect(service.findAllForTenant('t1')).resolves.toEqual([])
      expect(users.find).not.toHaveBeenCalled()
    })

    it('findByEmailForTenant devuelve null para un correo de otro hospital', async () => {
      users.findOne.mockResolvedValue({ id: UUID })
      memberships.findOne.mockResolvedValue(null)

      await expect(service.findByEmailForTenant('a@b.co', 't1')).resolves.toBeNull()
    })
  })

  describe('deleteForTenant (revocar acceso)', () => {
    it('devuelve false si el usuario no es miembro', async () => {
      memberships.findOne.mockResolvedValue(null)

      await expect(service.deleteForTenant(UUID, 't1', OTHER)).resolves.toBe(false)
    })

    it('no permite quitarse el acceso a uno mismo', async () => {
      memberships.findOne.mockResolvedValue({ id: 'm' })

      await expect(service.deleteForTenant(UUID, 't1', UUID)).rejects.toBeInstanceOf(ForbiddenException)
      expect(update.execute).not.toHaveBeenCalled()
    })

    const mockAccount = (row: Record<string, unknown> | undefined) =>
      users.manager.transaction.mockImplementation(async cb => cb({ query: jest.fn().mockResolvedValue(row ? [row] : []) }))
    const account = { is_platform_admin: false, other_tenants: 0, target_is_admin: false, actor_is_admin: false }

    it.each([
      ['administrador de plataforma', { ...account, is_platform_admin: true }, 'Platform administrator'],
      ['cuenta compartida con otro hospital', { ...account, other_tenants: 1 }, 'another hospital'],
      ['administrador gestionado por quien no lo es', { ...account, target_is_admin: true }, 'Only a hospital administrator']
    ])('prohíbe revocar a %s', async (_n, row, message) => {
      memberships.findOne.mockResolvedValue({ id: 'm' })
      mockAccount(row)

      await expect(service.deleteForTenant(UUID, 't1', OTHER)).rejects.toThrow(message)
      expect(update.execute).not.toHaveBeenCalled()
    })

    it('revoca la membresía, sube la versión de permisos y audita', async () => {
      memberships.findOne.mockResolvedValue({ id: 'm' })
      mockAccount({ ...account, target_is_admin: true, actor_is_admin: true })

      await expect(service.deleteForTenant(UUID, 't1', OTHER)).resolves.toBe(true)

      expect(update.set).toHaveBeenCalledWith(expect.objectContaining({ status: 'revoked' }))
      expect(update.execute).toHaveBeenCalled()
      expect(audit.audited).toHaveBeenCalled()
    })
  })

  describe('sendPasswordResetLinkForTenant', () => {
    it('devuelve null si no es miembro', async () => {
      memberships.findOne.mockResolvedValue(null)

      await expect(service.sendPasswordResetLinkForTenant(UUID, 't1', OTHER)).resolves.toBeNull()
    })

    it('un usuario puede pedir su propio enlace sin validaciones de cuenta gestionable', async () => {
      memberships.findOne.mockResolvedValue({ id: 'm' })

      const result = await service.sendPasswordResetLinkForTenant(UUID, 't1', UUID)

      expect(result).toEqual({ sent: true, expiresAt: new Date('2026-01-01') })
      expect(users.manager.transaction).not.toHaveBeenCalled()
      expect(passwordReset.request).toHaveBeenCalledWith({ userId: UUID, origin: 'admin', requestedBy: UUID, tenantId: 't1' })
    })
  })

  describe('lecturas crudas', () => {
    it('findByIdRaw rechaza ids que no son UUID', async () => {
      await expect(service.findByIdRaw("1' OR '1'='1")).resolves.toBeNull()
      expect(users.findOne).not.toHaveBeenCalled()
    })

    it('updatePassword devuelve null si el usuario no existe', async () => {
      users.findOne.mockResolvedValue(null)

      await expect(service.updatePassword(UUID, 'x')).resolves.toBeNull()
    })
  })
})
