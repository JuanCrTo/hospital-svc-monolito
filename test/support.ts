import { ExecutionContext, INestApplication, ModuleMetadata, ValidationPipe } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { JwtModule, JwtService } from '@nestjs/jwt'
import { Test } from '@nestjs/testing'
import { DataSource } from 'typeorm'
import { AuthGuard } from '../src/auth/auth.guard'
import { AllExceptionsFilter } from '../src/common/exception/exception.filter'
import { PermissionsGuard } from '../src/common/guards/permissions.guard'
import { ResponseInterceptor } from '../src/common/interceptors/response.interceptor'
import { IamAccessService } from '../src/iam/iam-access.service'

export const TEST_JWT_SECRET = 'solo-para-pruebas'

/** Dobles de la infraestructura (sin base de datos): estado del usuario y permisos que "resuelve" IAM. */
export interface InfraMocks {
  dataSource: { query: jest.Mock }
  access: { resolve: jest.Mock }
}

/**
 * Levanta la aplicación Nest EN MEMORIA: controladores reales + AuthGuard y PermissionsGuard reales como guards globales
 * y las mismas tuberías/filtros/interceptores globales de `main.ts`. Solo los servicios/repositorios se reemplazan por mocks.
 */
export async function createTestApp(
  metadata: Pick<ModuleMetadata, 'controllers' | 'providers'>
): Promise<{ app: INestApplication; infra: InfraMocks; sign: (payload: Record<string, unknown>) => string }> {
  const infra: InfraMocks = {
    dataSource: { query: jest.fn().mockResolvedValue([{ status: 'active', is_platform_admin: false }]) },
    access: { resolve: jest.fn() }
  }
  const moduleRef = await Test.createTestingModule({
    imports: [JwtModule.register({ secret: TEST_JWT_SECRET, signOptions: { expiresIn: 900 } })],
    controllers: metadata.controllers,
    providers: [
      ...(metadata.providers ?? []),
      { provide: DataSource, useValue: infra.dataSource },
      { provide: IamAccessService, useValue: infra.access },
      PermissionsGuard,
      { provide: APP_GUARD, useClass: AuthGuard },
      { provide: APP_GUARD, useExisting: PermissionsGuard }
    ]
  }).compile()
  const app = moduleRef.createNestApplication()
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
  app.useGlobalInterceptors(new ResponseInterceptor())
  app.useGlobalFilters(new AllExceptionsFilter())
  await app.init()
  const jwt = moduleRef.get(JwtService)
  return { app, infra, sign: payload => jwt.sign({ tokenType: 'access', ...payload }) }
}

/** Resultado de IamAccessService.resolve con los permisos indicados. */
export const grant = (...permissions: string[]) => ({ membership: { permissionsVersion: 1 }, permissions: new Set(permissions), grants: [] })

/** Construye un ExecutionContext mínimo (HTTP) para probar guards sin levantar la aplicación. */
export function buildContext(options: { request?: Record<string, unknown>; handler?: () => void; cls?: new () => unknown } = {}): ExecutionContext {
  const request = options.request ?? {}
  const handler = options.handler ?? function handler() {}
  const cls = options.cls ?? class Controller {}
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => handler,
    getClass: () => cls
  } as unknown as ExecutionContext
}

/** Aplica metadatos (lo que hacen @Public, @RequirePermission, @AuthenticatedOnly) a un método de una clase de prueba. */
export function handlerWith(metadata: Record<string, unknown>): { handler: () => void; cls: new () => unknown } {
  class Controller {
    method(): void {}
  }
  for (const [key, value] of Object.entries(metadata)) Reflect.defineMetadata(key, value, Controller.prototype.method)
  return { handler: Controller.prototype.method, cls: Controller }
}
