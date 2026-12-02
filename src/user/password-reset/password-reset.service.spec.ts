import { PasswordResetService } from './password-reset.service'

const build = (sendImpl: jest.Mock) => {
  const insert = jest.fn().mockResolvedValue({ identifiers: [{ id: 'tok-1' }] })
  const repo = { update: jest.fn().mockResolvedValue({}), insert }
  const manager = { getRepository: () => repo }
  const tokenRepository = { update: jest.fn().mockResolvedValue({}) }
  const emailService = { sendEmailForgotPassword: sendImpl }
  const service = new PasswordResetService(
    tokenRepository as never,
    emailService as never,
    { get: () => 'https://h.test' } as never,
    { record: jest.fn() } as never,
    { transaction: jest.fn(async (fn: (m: unknown) => unknown) => fn(manager)) } as never
  )
  return { service, tokenRepository, insert }
}

describe('PasswordResetService.request: estado del correo', () => {
  it('publica el id del token para que el consumidor registre el estado', async () => {
    const send = jest.fn().mockResolvedValue({})
    const { service, tokenRepository } = build(send)
    await service.request({ userId: 'u1', origin: 'self' })
    expect(send).toHaveBeenCalledWith('u1', expect.stringContaining('/reset-password?token='), 'tok-1')
    expect(tokenRepository.update).not.toHaveBeenCalled()
  })

  it('si no se pudo encolar → failed con motivo, sin lanzar', async () => {
    const { service, tokenRepository } = build(jest.fn().mockRejectedValue(new Error('RabbitMQ down')))
    await expect(service.request({ userId: 'u1', origin: 'self' })).resolves.toHaveProperty('expiresAt')
    expect(tokenRepository.update).toHaveBeenCalledWith(
      { id: 'tok-1' },
      expect.objectContaining({ emailStatus: 'failed', emailError: 'Not queued: RabbitMQ down' })
    )
  })
})
