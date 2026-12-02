import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { CareAccessService } from './care-access.service'
import { CareRelationshipTarget } from './care-resource.constants'
import {
  ACCESS_REASON_HEADER,
  ACCESS_REASON_MIN_LENGTH,
  CARE_ACCESS_REQUEST_KEY,
  CARE_RELATIONSHIP_PARAM_KEY,
  PATIENT_ACCESS_ALL_PERMISSION
} from './care-access.constants'

/**
 * Exige relación de atención con el paciente del parámetro de ruta. Sin relación, el acceso
 * solo se concede como "break-the-glass" con un motivo en la cabecera X-Access-Reason, que queda auditado.
 * Se ejecuta después de los guards globales (request.auth ya validado con el permiso de la ruta).
 */
@Injectable()
export class CareRelationshipGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly careAccessService: CareAccessService,
    private readonly auditService: AuditService
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const target = this.reflector.getAllAndOverride<CareRelationshipTarget>(CARE_RELATIONSHIP_PARAM_KEY, [ctx.getHandler(), ctx.getClass()])
    const request = ctx.switchToHttp().getRequest()
    const auth: AuthContext | undefined = request.auth
    if (!target || !auth?.tenantId) return true

    const name = target.name ?? (target.resource ? 'id' : 'patientId')
    const raw = target.source === 'query' ? request.query?.[name] : request.params?.[name]
    const identifier: string | undefined = Array.isArray(raw) ? raw[0] : raw
    if (!identifier) return true

    // Recurso inexistente (o de otro hospital): se deja pasar para que el servicio responda 404.
    const patientId = target.resource ? await this.careAccessService.resolvePatientId(target.resource, identifier, auth.tenantId) : identifier
    if (!patientId) return true
    // Para CareReadAuditInterceptor: qué paciente/recurso se consulta en esta petición.
    request[CARE_ACCESS_REQUEST_KEY] = { patientId, resource: target.resource ?? 'patient', resourceId: identifier, breakGlass: false }

    if (await this.careAccessService.hasPermission(auth, PATIENT_ACCESS_ALL_PERMISSION)) return true
    if (await this.careAccessService.hasCareRelationship(auth, patientId)) return true

    const header = request.headers?.[ACCESS_REASON_HEADER]
    const reason = (Array.isArray(header) ? header[0] : header)?.toString().trim()
    if (!reason || reason.length < ACCESS_REASON_MIN_LENGTH) {
      throw new ForbiddenException(
        `No care relationship with this patient. For emergency access send the ${ACCESS_REASON_HEADER} header ` +
          `(min. ${ACCESS_REASON_MIN_LENGTH} characters); the access will be audited.`
      )
    }

    request[CARE_ACCESS_REQUEST_KEY].breakGlass = true
    await this.auditService.record({
      action: 'READ',
      resourceType: 'break_glass',
      resourceId: patientId,
      tenantId: auth.tenantId,
      facilityId: auth.facilityId ?? null,
      actorUserId: auth.userId,
      afterSummary: {
        patientId,
        resource: target.resource ?? 'patient',
        resourceId: identifier,
        reason: reason.slice(0, 500),
        method: request.method,
        path: request.originalUrl ?? request.url
      }
    })
    return true
  }
}
