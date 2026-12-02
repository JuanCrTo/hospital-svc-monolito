import { UnauthorizedException } from '@nestjs/common'
import { hashPassword } from 'src/utils/utils'
import { AuthService } from './auth.service'

const META = { ip: '10.0.0.1', userAgent: 'jest' }

describe('AuthService', () => {
  let users: { findByEmailRaw: jest.Mock; findByIdRaw: jest.Mock }
  let jwt: { signAsync: jest.Mock }
  let iam: { listAvailableContexts: jest.Mock; getContext: jest.Mock; contextNames: jest.Mock; acceptInvitation: jest.Mock }
  let refreshTokens: { issue: jest.Mock; rotate: jest.Mock; revoke: jest.Mock }
  let passwordReset: { request: jest.Mock; confirm: jest.Mock }
  let events: { isThrottled: jest.Mock; record: jest.Mock; tooManyRequests: jest.Mock }
  let service: AuthService
  let activeUser: { id: string; passwordHash: string; status: string; isPlatformAdmin: boolean }

  beforeAll(async () => {
    activeUser = { id: 'u1', passwordHash: await hashPassword('Correct#123'), status: 'active', isPlatformAdmin: false }
  })

  beforeEach(() => {
    users = { findByEmailRaw: jest.fn().mockResolvedValue(activeUser), findByIdRaw: jest.fn().mockResolvedValue(activeUser) }
    jwt = { signAsync: jest.fn().mockResolvedValue('signed.jwt') }
    iam = {
      listAvailableContexts: jest.fn().mockResolvedValue([]),
      getContext: jest.fn().mockResolvedValue({ permissionsVersion: 2 }),
      contextNames: jest.fn().mockResolvedValue({ tenantName: 'Hospital', facilityName: 'Sede' }),
      acceptInvitation: jest.fn()
    }
    refreshTokens = { issue: jest.fn().mockResolvedValue({ token: 'refresh-1' }), rotate: jest.fn(), revoke: jest.fn() }
    passwordReset = { request: jest.fn(), confirm: jest.fn() }
    events = { isThrottled: jest.fn().mockResolvedValue(false), record: jest.fn(), tooManyRequests: jest.fn().mockReturnValue(new Error('429')) }
    service = new AuthService(
      users as never,
      jwt as never,
      {} as never,
      {} as never,
      iam as never,
      refreshTokens as never,
      passwordReset as never,
      events as never
    )
  })

  describe('signIn', () => {
    it('emite tokens y registra el éxito con credenciales correctas', async () => {
      const result = await service.signIn('a@b.co', 'Correct#123', META)

      expect(result).toMatchObject({ access_token: 'signed.jwt', refresh_token: 'refresh-1', token_type: 'Bearer', expires_in: 900, context: null })
      expect(jwt.signAsync).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', tokenType: 'access', tenantId: null }))
      expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'success', userId: 'u1' }))
    })

    it('selecciona automáticamente el contexto cuando el usuario solo tiene uno', async () => {
      const context = { tenantId: 't1', facilityId: 'f1', permissionsVersion: 5 }
      iam.listAvailableContexts.mockResolvedValue([context])

      const result = await service.signIn('a@b.co', 'Correct#123', META)

      expect(result.context).toBe(context)
      expect(jwt.signAsync).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't1', facilityId: 'f1', permissionsVersion: 5 }))
    })

    it('no selecciona contexto si hay varios', async () => {
      iam.listAvailableContexts.mockResolvedValue([{ tenantId: 'a' }, { tenantId: 'b' }])

      const result = await service.signIn('a@b.co', 'Correct#123', META)

      expect(result.context).toBeNull()
    })

    it.each([
      ['contraseña incorrecta', 'bad_password', 'Wrong#123', () => activeUser],
      ['cuenta inexistente', 'unknown_account', 'Correct#123', () => null],
      ['cuenta bloqueada', 'status_blocked', 'Correct#123', () => ({ ...activeUser, status: 'blocked' })]
    ])('responde 401 y registra el fallo (%s)', async (_n, reason, password, user) => {
      users.findByEmailRaw.mockResolvedValue(user())

      await expect(service.signIn('a@b.co', password, META)).rejects.toBeInstanceOf(UnauthorizedException)

      expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'failure', details: { reason } }))
      expect(refreshTokens.issue).not.toHaveBeenCalled()
    })

    it('bloquea (sin consultar usuarios) cuando se superó el límite de intentos', async () => {
      events.isThrottled.mockResolvedValue(true)

      await expect(service.signIn('a@b.co', 'Correct#123', META)).rejects.toThrow('429')

      expect(users.findByEmailRaw).not.toHaveBeenCalled()
      expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'blocked' }))
    })
  })

  describe('refresh', () => {
    it('registra el fallo y relanza si el refresh token es inválido', async () => {
      refreshTokens.rotate.mockRejectedValue(new UnauthorizedException('Invalid refresh token'))

      await expect(service.refresh('x', META)).rejects.toBeInstanceOf(UnauthorizedException)

      expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'refresh', outcome: 'failure' }))
    })

    it('rota el token y devuelve el contexto con su versión de permisos', async () => {
      refreshTokens.rotate.mockResolvedValue({ userId: 'u1', tenantId: 't1', facilityId: null, isPlatformAdmin: false, refreshToken: 'refresh-2' })

      const result = await service.refresh('r1', META)

      expect(result.refresh_token).toBe('refresh-2')
      expect(result.context).toMatchObject({ tenantId: 't1', tenantName: 'Hospital', permissionsVersion: 2 })
    })

    it('responde 401 si la membresía dejó de estar activa', async () => {
      refreshTokens.rotate.mockResolvedValue({ userId: 'u1', tenantId: 't1', facilityId: null, isPlatformAdmin: false, refreshToken: 'r2' })
      iam.getContext.mockRejectedValue(new Error('no membership'))

      await expect(service.refresh('r1', META)).rejects.toThrow('Membership is no longer active')
    })

    it('sin hospital en el token devuelve contexto nulo', async () => {
      refreshTokens.rotate.mockResolvedValue({ userId: 'u1', tenantId: null, facilityId: null, isPlatformAdmin: true, refreshToken: 'r2' })

      const result = await service.refresh('r1', META)

      expect(result.context).toBeNull()
      expect(iam.getContext).not.toHaveBeenCalled()
    })
  })

  describe('logout', () => {
    it.each([
      ['usuario', 'u1', 'success'],
      ['token desconocido', null, 'failure']
    ])('registra %s como %s', async (_n, userId, outcome) => {
      refreshTokens.revoke.mockResolvedValue(userId)

      await service.logout('r')

      expect(events.record).toHaveBeenCalledWith({ eventType: 'logout', outcome, userId })
    })
  })

  describe('selectContext', () => {
    it('responde 401 si el usuario no existe o no está activo', async () => {
      users.findByIdRaw.mockResolvedValue({ ...activeUser, status: 'blocked' })

      await expect(service.selectContext('u1', { tenantId: 't1' } as never)).rejects.toBeInstanceOf(UnauthorizedException)
    })

    it('emite un token con el nuevo contexto y registra el cambio', async () => {
      const result = await service.selectContext('u1', { tenantId: 't1', facilityId: 'f1' } as never)

      expect(result.context).toMatchObject({ tenantId: 't1', facilityId: 'f1', permissionsVersion: 2 })
      expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'context_switch', outcome: 'success' }))
    })

    it('registra el fallo y relanza si el usuario no pertenece al hospital', async () => {
      iam.getContext.mockRejectedValue(new Error('forbidden'))

      await expect(service.selectContext('u1', { tenantId: 't9' } as never)).rejects.toThrow('forbidden')

      expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'context_switch', outcome: 'failure' }))
    })
  })

  describe('handleForgotPassword', () => {
    const generic = { message: 'If the account exists, a password reset link has been sent' }

    it('envía el enlace solo a cuentas activas', async () => {
      await expect(service.handleForgotPassword('a@b.co')).resolves.toEqual(generic)

      expect(passwordReset.request).toHaveBeenCalledWith({ userId: 'u1', origin: 'self' })
    })

    it.each([
      ['inexistente', null],
      ['bloqueada', { ...({} as object), id: 'u2', status: 'blocked' }]
    ])('responde igual (sin enumerar cuentas) si la cuenta es %s', async (_n, user) => {
      users.findByEmailRaw.mockResolvedValue(user)

      await expect(service.handleForgotPassword('a@b.co')).resolves.toEqual(generic)

      expect(passwordReset.request).not.toHaveBeenCalled()
    })

    it('responde igual cuando se supera el límite', async () => {
      events.isThrottled.mockResolvedValue(true)

      await expect(service.handleForgotPassword('a@b.co')).resolves.toEqual(generic)

      expect(users.findByEmailRaw).not.toHaveBeenCalled()
    })
  })

  describe('confirmPasswordReset', () => {
    it('registra el éxito', async () => {
      passwordReset.confirm.mockResolvedValue('u1')

      await service.confirmPasswordReset('t', 'p')

      expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'password_reset_confirm', outcome: 'success', userId: 'u1' }))
    })

    it('registra el fallo y relanza el error', async () => {
      passwordReset.confirm.mockRejectedValue(new Error('expired'))

      await expect(service.confirmPasswordReset('t', 'p')).rejects.toThrow('expired')

      expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'failure', details: { reason: 'expired' } }))
    })

    it('bloquea con 429 cuando hay demasiados intentos fallidos', async () => {
      events.isThrottled.mockResolvedValue(true)

      await expect(service.confirmPasswordReset('t', 'p')).rejects.toThrow('429')

      expect(passwordReset.confirm).not.toHaveBeenCalled()
    })
  })

  describe('acceptInvitation', () => {
    it('registra el fallo y relanza', async () => {
      iam.acceptInvitation.mockRejectedValue(new Error('bad token'))

      await expect(service.acceptInvitation('t', 'p')).rejects.toThrow('bad token')

      expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'invitation_accept', outcome: 'failure' }))
    })

    it('registra el éxito', async () => {
      await service.acceptInvitation('t', 'p')

      expect(events.record).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'invitation_accept', outcome: 'success' }))
    })
  })
})
