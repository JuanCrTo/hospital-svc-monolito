import { Request } from 'express'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { AuthController } from './auth.controller'
import { AuthService } from './auth.service'

describe('AuthController', () => {
  let service: jest.Mocked<Record<keyof AuthService, jest.Mock>>
  let controller: AuthController
  const request = { headers: { 'user-agent': 'jest' }, ip: '10.0.0.1', socket: { remoteAddress: '10.0.0.1' } } as unknown as Request

  beforeEach(() => {
    service = {
      signIn: jest.fn(),
      refresh: jest.fn(),
      logout: jest.fn(),
      acceptInvitation: jest.fn(),
      selectContext: jest.fn(),
      handleForgotPassword: jest.fn(),
      confirmPasswordReset: jest.fn()
    } as never
    controller = new AuthController(service as unknown as AuthService)
  })

  it('signIn delega credenciales y metadatos (user-agent) al servicio', async () => {
    service.signIn.mockResolvedValue({ access_token: 'a' })

    const result = await controller.signIn({ email: 'a@b.co', password: 'Pw1!' }, request)

    expect(result).toEqual({ access_token: 'a' })
    expect(service.signIn).toHaveBeenCalledWith('a@b.co', 'Pw1!', expect.objectContaining({ userAgent: 'jest' }))
  })

  it('signIn usa userAgent nulo si la cabecera no viene', async () => {
    await controller.signIn({ email: 'a@b.co', password: 'Pw1!' }, { headers: {}, socket: {} } as unknown as Request)

    expect(service.signIn.mock.calls[0][2].userAgent).toBeNull()
  })

  it('refresh y logout pasan el refreshToken', async () => {
    await controller.refresh({ refreshToken: 'r' }, request)
    await controller.logout({ refreshToken: 'r' })

    expect(service.refresh).toHaveBeenCalledWith('r', expect.any(Object))
    expect(service.logout).toHaveBeenCalledWith('r')
  })

  it('selectContext usa el usuario autenticado, no uno del cuerpo', async () => {
    const user = { userId: 'u1' } as AuthContext

    await controller.selectContext(user, { tenantId: 't1' } as never)

    expect(service.selectContext).toHaveBeenCalledWith('u1', { tenantId: 't1' })
  })

  it('acceptInvitation, forgotPassword y confirmPasswordReset delegan', async () => {
    service.handleForgotPassword.mockResolvedValue({ message: 'ok' })

    await controller.acceptInvitation({ token: 't', password: 'p' } as never)
    const forgot = await controller.forgotPassword({ email: 'a@b.co' })
    await controller.confirmPasswordReset({ token: 't', password: 'p' } as never)

    expect(service.acceptInvitation).toHaveBeenCalledWith('t', 'p')
    expect(forgot).toEqual({ message: 'ok' })
    expect(service.confirmPasswordReset).toHaveBeenCalledWith('t', 'p')
  })
})
