import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common'
import { PortalPatientService } from '../services/portal-patient.service'
import { PortalRequest } from '../interfaces/portal-request.interface'

/**
 * Se ejecuta después de los guards globales (AuthGuard + PermissionsGuard), por lo que
 * `request.auth` ya está validado. Resuelve el paciente propietario de la sesión y lo
 * deja en `request.patient` para que ningún endpoint del portal reciba un patientId del cliente.
 */
@Injectable()
export class PatientPortalGuard implements CanActivate {
  constructor(private readonly portalPatientService: PortalPatientService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const request = ctx.switchToHttp().getRequest<PortalRequest>()
    const auth = request.auth
    if (!auth?.userId || !auth.tenantId) throw new ForbiddenException('Active tenant context is required')

    request.patient = await this.portalPatientService.resolve(auth.userId, auth.tenantId, auth.facilityId ?? null)
    return true
  }
}
