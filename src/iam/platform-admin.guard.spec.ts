import { ForbiddenException } from '@nestjs/common'
import { buildContext } from '../../test/support'
import { logContextStorage } from '../common/logging/log-context.storage'
import { LogContext } from '../common/logging/log-context.interface'
import { PlatformAdminGuard } from './platform-admin.guard'

describe('PlatformAdminGuard', () => {
  const guard = new PlatformAdminGuard()

  it('permite el paso a un administrador de plataforma', () => {
    const ctx = buildContext({ request: { user: { isPlatformAdmin: true } } })

    expect(guard.canActivate(ctx)).toBe(true)
  })

  it.each([
    ['sin usuario en la petición', {}],
    ['isPlatformAdmin = false', { user: { isPlatformAdmin: false } }],
    ['isPlatformAdmin ausente', { user: {} }],
    ['isPlatformAdmin como texto "true"', { user: { isPlatformAdmin: 'true' } }],
    ['isPlatformAdmin = 1', { user: { isPlatformAdmin: 1 } }]
  ])('rechaza con 403 cuando hay %s', (_nombre, request) => {
    const ctx = buildContext({ request })

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException)
  })

  it('eleva el contexto RLS a plataforma solo cuando autoriza', () => {
    const store: LogContext = { requestId: 'r1', ip: null, isPlatformAdmin: false }

    logContextStorage.run(store, () => {
      guard.canActivate(buildContext({ request: { user: { isPlatformAdmin: true } } }))
    })

    expect(store.isPlatformAdmin).toBe(true)
  })

  it('no eleva el contexto RLS cuando rechaza', () => {
    const store: LogContext = { requestId: 'r2', ip: null, isPlatformAdmin: false }

    logContextStorage.run(store, () => {
      expect(() => guard.canActivate(buildContext({ request: { user: { isPlatformAdmin: false } } }))).toThrow(ForbiddenException)
    })

    expect(store.isPlatformAdmin).toBe(false)
  })
})
