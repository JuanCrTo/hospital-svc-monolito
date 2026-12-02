import { createParamDecorator, ExecutionContext, InternalServerErrorException } from '@nestjs/common'
import { PatientContext } from '../interfaces/patient-context.interface'
import { PortalRequest } from '../interfaces/portal-request.interface'

/** Inyecta el paciente autenticado. Requiere `@PatientPortalEndpoint()` en el controller o handler. */
export const CurrentPatient = createParamDecorator((_data: unknown, ctx: ExecutionContext): PatientContext => {
  const request = ctx.switchToHttp().getRequest<PortalRequest>()
  if (!request.patient) throw new InternalServerErrorException('PatientPortalGuard was not applied to this route')
  return request.patient
})
