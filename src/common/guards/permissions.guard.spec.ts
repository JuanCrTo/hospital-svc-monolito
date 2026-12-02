import { ForbiddenException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { buildContext, handlerWith } from '../../../test/support'
import { AUTHENTICATED_ONLY_KEY } from '../../decorators/request/authenticated-only.decorator'
import { IS_PUBLIC_KEY } from '../../decorators/request/public.decorator'
import { PERMISSIONS_KEY } from '../../decorators/request/require-permission.decorator'
import { IamAccessService } from '../../iam/iam-access.service'
import { LogContext } from '../logging/log-context.interface'
import { logContextStorage } from '../logging/log-context.storage'
import { PermissionsGuard } from './permissions.guard'

describe('PermissionsGuard', () => {
  let access: { resolve: jest.Mock }
  let guard: PermissionsGuard

  const resolved = (permissions: string[], permissionsVersion = 3) => ({
    membership: { permissionsVersion },
    permissions: new Set(permissions),
    grants: []
  })
  const token = (extra: Record<string, unknown> = {}) => ({ userId: 'u1', tenantId: 't1', facilityId: 'f1', permissionsVersion: 3, ...extra })
  const run = (metadata: Record<string, unknown>, user?: Record<string, unknown>) => {
    const request: Record<string, unknown> = { user }
    const { handler, cls } = handlerWith(metadata)
    return { request, promise: guard.canActivate(buildContext({ request, handler, cls })) }
  }

  beforeEach(() => {
    access = { resolve: jest.fn().mockResolvedValue(resolved(['patient:read', 'patient:write'])) }
    guard = new PermissionsGuard(new Reflector(), access as unknown as IamAccessService)
  })

  describe('rutas públicas y autenticación', () => {
    it('permite rutas @Public sin usuario ni consulta de permisos', async () => {
      await expect(run({ [IS_PUBLIC_KEY]: true }).promise).resolves.toBe(true)
      expect(access.resolve).not.toHaveBeenCalled()
    })

    it.each([
      ['sin usuario', undefined],
      ['usuario sin userId', {}]
    ])('rechaza con 403 %s', async (_n, user) => {
      await expect(run({ [PERMISSIONS_KEY]: ['patient:read'] }, user).promise).rejects.toThrow('Authentication is required')
    })
  })

  describe('rutas @AuthenticatedOnly', () => {
    it('conserva el contexto si la membresía sigue vigente', async () => {
      const { request, promise } = run({ [AUTHENTICATED_ONLY_KEY]: true }, token({ isPlatformAdmin: true }))

      await expect(promise).resolves.toBe(true)
      expect(request['auth']).toEqual({ userId: 'u1', tenantId: 't1', facilityId: 'f1', permissionsVersion: 3, isPlatformAdmin: true })
    })

    it('descarta el contexto si la membresía ya no es válida', async () => {
      access.resolve.mockResolvedValue(null)
      const { request, promise } = run({ [AUTHENTICATED_ONLY_KEY]: true }, token())

      await expect(promise).resolves.toBe(true)
      expect(request['auth']).toEqual({ userId: 'u1', tenantId: null, facilityId: null, permissionsVersion: null, isPlatformAdmin: false })
    })

    it('descarta el contexto si la versión de permisos cambió', async () => {
      access.resolve.mockResolvedValue(resolved([], 9))
      const { request, promise } = run({ [AUTHENTICATED_ONLY_KEY]: true }, token())

      await promise

      expect(request['auth']).toMatchObject({ tenantId: null, facilityId: null, permissionsVersion: null })
    })

    it('no consulta permisos si el token no trae hospital', async () => {
      const { request, promise } = run({ [AUTHENTICATED_ONLY_KEY]: true }, { userId: 'u1' })

      await promise

      expect(access.resolve).not.toHaveBeenCalled()
      expect(request['auth']).toMatchObject({ tenantId: null, facilityId: null, permissionsVersion: null })
    })

    it('trata isPlatformAdmin distinto de true como falso', async () => {
      const { request, promise } = run({ [AUTHENTICATED_ONLY_KEY]: true }, token({ isPlatformAdmin: 'true' }))

      await promise

      expect((request['auth'] as { isPlatformAdmin: boolean }).isPlatformAdmin).toBe(false)
    })
  })

  describe('rutas con permisos', () => {
    it.each([
      ['sin metadatos de permiso', undefined],
      ['con lista de permisos vacía', []]
    ])('deniega por defecto una ruta %s', async (_n, required) => {
      const metadata = required ? { [PERMISSIONS_KEY]: required } : {}

      await expect(run(metadata, token()).promise).rejects.toThrow('No permission metadata defined for this route')
    })

    it('exige hospital activo en el token', async () => {
      await expect(run({ [PERMISSIONS_KEY]: ['patient:read'] }, { userId: 'u1' }).promise).rejects.toThrow('Active tenant context is required')
      expect(access.resolve).not.toHaveBeenCalled()
    })

    it('rechaza si no hay membresía activa', async () => {
      access.resolve.mockResolvedValue(null)

      await expect(run({ [PERMISSIONS_KEY]: ['patient:read'] }, token()).promise).rejects.toThrow('No active membership for this context')
    })

    it('rechaza si los permisos cambiaron desde que se emitió el token', async () => {
      access.resolve.mockResolvedValue(resolved(['patient:read'], 4))

      await expect(run({ [PERMISSIONS_KEY]: ['patient:read'] }, token({ permissionsVersion: 3 })).promise).rejects.toThrow(
        'Permissions changed; sign in again'
      )
    })

    it('acepta tokens sin permissionsVersion (no compara versión)', async () => {
      const { promise } = run({ [PERMISSIONS_KEY]: ['patient:read'] }, { userId: 'u1', tenantId: 't1' })

      await expect(promise).resolves.toBe(true)
    })

    it('rechaza con 403 si falta un permiso requerido', async () => {
      const { promise } = run({ [PERMISSIONS_KEY]: ['patient:read', 'patient:delete'] }, token())

      await expect(promise).rejects.toThrow(new ForbiddenException('Insufficient permissions'))
    })

    it('exige TODOS los permisos y no solo uno', async () => {
      access.resolve.mockResolvedValue(resolved(['patient:read']))

      await expect(run({ [PERMISSIONS_KEY]: ['patient:read', 'patient:write'] }, token()).promise).rejects.toBeInstanceOf(ForbiddenException)
    })

    it('autoriza y publica request.auth con la versión vigente', async () => {
      const { request, promise } = run({ [PERMISSIONS_KEY]: ['patient:read'] }, token({ facilityId: undefined, isPlatformAdmin: true }))

      await expect(promise).resolves.toBe(true)
      expect(access.resolve).toHaveBeenCalledWith('u1', 't1', null)
      expect(request['auth']).toEqual({ userId: 'u1', tenantId: 't1', facilityId: null, permissionsVersion: 3, isPlatformAdmin: true })
    })

    it('anota el contexto de log sin elevar a plataforma aunque el usuario lo sea', async () => {
      const store: LogContext = { requestId: 'r', ip: null, isPlatformAdmin: true }

      await logContextStorage.run(store, () => run({ [PERMISSIONS_KEY]: ['patient:read'] }, token({ isPlatformAdmin: true })).promise)

      expect(store).toMatchObject({ actorUserId: 'u1', tenantId: 't1', facilityId: 'f1', isPlatformAdmin: false })
    })
  })
})
