import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { from, Observable } from 'rxjs'
import { concatMap } from 'rxjs/operators'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { AUDIT_PATIENT_READ_KEY, AuditPatientReadTarget, CARE_ACCESS_REQUEST_KEY, CareAccessRequestInfo } from './care-access.constants'

/**
 * Registra en audit_logs cada LECTURA exitosa de información clínica de un paciente
 * (quién vio qué historia, cuándo y desde dónde). Las escrituras ya se auditan en cada servicio.
 * Si el registro falla, la respuesta no se entrega: no hay acceso a datos clínicos sin rastro.
 */
@Injectable()
export class CareReadAuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(CareReadAuditInterceptor.name)

  constructor(
    private readonly auditService: AuditService,
    private readonly reflector: Reflector
  ) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = ctx.switchToHttp().getRequest()
    if (request.method !== 'GET') return next.handle()

    return next.handle().pipe(
      concatMap(body => {
        const auth: AuthContext | undefined = request.auth
        const entry = this.buildEntry(ctx, request, body)
        if (!entry || !auth?.tenantId) return from(Promise.resolve(body))
        return from(
          this.auditService
            .record({
              action: 'READ',
              ...entry,
              tenantId: auth.tenantId,
              facilityId: auth.facilityId ?? null,
              actorUserId: auth.userId
            })
            .then(() => body)
            .catch(error => {
              this.logger.error(`READ audit failed (${entry.resourceType}): ${(error as Error).message}`)
              throw error
            })
        )
      })
    )
  }

  private buildEntry(
    ctx: ExecutionContext,
    request: any,
    body: unknown
  ): { resourceType: string; resourceId: string | null; afterSummary: Record<string, unknown> } | null {
    const path = request.route?.path ?? request.path
    const info: CareAccessRequestInfo | undefined = request[CARE_ACCESS_REQUEST_KEY]
    if (info) {
      return {
        resourceType: info.resource,
        resourceId: info.resource === 'patient' ? info.patientId : info.resourceId,
        afterSummary: { patientId: info.patientId, path, breakGlass: info.breakGlass }
      }
    }

    const target = this.reflector.getAllAndOverride<AuditPatientReadTarget>(AUDIT_PATIENT_READ_KEY, [ctx.getHandler(), ctx.getClass()])
    if (!target) return null
    if (target.mode === 'search') {
      // Búsquedas: qué filtros se usaron y cuántos pacientes se vieron (sin copiar datos personales).
      const filters = Object.keys(request.query ?? {}).filter(key => request.query[key] !== undefined && request.query[key] !== '')
      const data = (body as { data?: unknown })?.data ?? body
      return {
        resourceType: 'patient_search',
        resourceId: null,
        afterSummary: { path, filters, resultCount: Array.isArray(data) ? data.length : null }
      }
    }
    const patientId = request.params?.[target.param ?? 'id']
    return patientId ? { resourceType: 'patient', resourceId: patientId, afterSummary: { patientId, path, breakGlass: false } } : null
  }
}
