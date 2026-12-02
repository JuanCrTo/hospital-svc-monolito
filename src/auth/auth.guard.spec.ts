import { UnauthorizedException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { JwtService } from '@nestjs/jwt'
import { DataSource } from 'typeorm'
import { buildContext, handlerWith } from '../../test/support'
import { IS_PUBLIC_KEY } from '../decorators/request/public.decorator'
import { logContextStorage } from '../common/logging/log-context.storage'
import { LogContext } from '../common/logging/log-context.interface'
import { AuthGuard } from './auth.guard'

describe('AuthGuard', () => {
  let jwt: { verifyAsync: jest.Mock }
  let dataSource: { query: jest.Mock }
  let guard: AuthGuard

  const payload = () => ({ userId: 'u1', tenantId: 't1', facilityId: 'f1', tokenType: 'access', iat: 1, exp: 2 })
  const protectedCtx = (headers: Record<string, string> = { authorization: 'Bearer abc' }) => {
    const request: Record<string, unknown> = { headers }
    return { request, ctx: buildContext({ request }) }
  }

  beforeEach(() => {
    jwt = { verifyAsync: jest.fn().mockResolvedValue(payload()) }
    dataSource = { query: jest.fn().mockResolvedValue([{ status: 'active', is_platform_admin: false }]) }
    guard = new AuthGuard(jwt as unknown as JwtService, new Reflector(), dataSource as unknown as DataSource)
  })

  it('deja pasar rutas @Public sin leer el token', async () => {
    const { handler, cls } = handlerWith({ [IS_PUBLIC_KEY]: true })

    await expect(guard.canActivate(buildContext({ request: { headers: {} }, handler, cls }))).resolves.toBe(true)
    expect(jwt.verifyAsync).not.toHaveBeenCalled()
  })

  it.each([
    ['no hay cabecera Authorization', {}],
    ['el esquema no es Bearer', { authorization: 'Basic abc' }],
    ['solo viene el esquema Bearer', { authorization: 'Bearer' }]
  ])('responde 401 cuando %s', async (_n, headers) => {
    const { ctx } = protectedCtx(headers as Record<string, string>)

    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedException)
    expect(jwt.verifyAsync).not.toHaveBeenCalled()
  })

  it('responde 401 si la firma o la expiración del JWT no son válidas', async () => {
    jwt.verifyAsync.mockRejectedValue(new Error('jwt expired'))

    await expect(guard.canActivate(protectedCtx().ctx)).rejects.toBeInstanceOf(UnauthorizedException)
  })

  it('rechaza tokens que no son de acceso (p. ej. de restablecimiento de contraseña)', async () => {
    jwt.verifyAsync.mockResolvedValue({ ...payload(), tokenType: 'password_reset' })

    await expect(guard.canActivate(protectedCtx().ctx)).rejects.toBeInstanceOf(UnauthorizedException)
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('acepta tokens sin tokenType (compatibilidad)', async () => {
    jwt.verifyAsync.mockResolvedValue({ userId: 'u1' })

    await expect(guard.canActivate(protectedCtx().ctx)).resolves.toBe(true)
  })

  it.each([
    ['el usuario ya no existe', []],
    ['el usuario está bloqueado', [{ status: 'blocked', is_platform_admin: false }]],
    ['el usuario está inactivo', [{ status: 'inactive', is_platform_admin: false }]]
  ])('responde 401 si %s en la base de datos', async (_n, rows) => {
    dataSource.query.mockResolvedValue(rows)

    await expect(guard.canActivate(protectedCtx().ctx)).rejects.toBeInstanceOf(UnauthorizedException)
  })

  it('consulta el estado del usuario con el userId del token', async () => {
    await guard.canActivate(protectedCtx().ctx)

    expect(dataSource.query).toHaveBeenCalledWith(expect.stringContaining('FROM "users"'), ['u1'])
  })

  it('publica el payload en request.user sin iat/exp', async () => {
    const { request, ctx } = protectedCtx()

    await expect(guard.canActivate(ctx)).resolves.toBe(true)

    expect(request['user']).toEqual({ userId: 'u1', tenantId: 't1', facilityId: 'f1', tokenType: 'access', isPlatformAdmin: false })
  })

  it('toma isPlatformAdmin de la base y no del token', async () => {
    jwt.verifyAsync.mockResolvedValue({ ...payload(), isPlatformAdmin: true })
    const { request, ctx } = protectedCtx()

    await guard.canActivate(ctx)

    expect((request['user'] as { isPlatformAdmin: boolean }).isPlatformAdmin).toBe(false)
  })

  it('marca isPlatformAdmin cuando la base lo confirma', async () => {
    dataSource.query.mockResolvedValue([{ status: 'active', is_platform_admin: true }])
    const { request, ctx } = protectedCtx()

    await guard.canActivate(ctx)

    expect((request['user'] as { isPlatformAdmin: boolean }).isPlatformAdmin).toBe(true)
  })

  it('completa el contexto de log sin elevar a plataforma', async () => {
    dataSource.query.mockResolvedValue([{ status: 'active', is_platform_admin: true }])
    const store: LogContext = { requestId: 'r', ip: null, isPlatformAdmin: true }

    await logContextStorage.run(store, () => guard.canActivate(protectedCtx().ctx))

    expect(store).toMatchObject({ actorUserId: 'u1', tenantId: 't1', facilityId: 'f1', isPlatformAdmin: false })
  })
})
