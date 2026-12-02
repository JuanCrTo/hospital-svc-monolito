import { applyDecorators, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { PORTAL_API_TAG, PORTAL_PERMISSION } from '../constants/portal.constants'
import { PatientPortalGuard } from '../guards/patient-portal.guard'

/**
 * Marca un controller/handler como endpoint de autoservicio del paciente:
 * JWT + permiso `portal:access` + resolución del paciente propietario.
 */
export function PatientPortalEndpoint(tag: string = PORTAL_API_TAG) {
  return applyDecorators(ApiTags(tag), ApiBearerAuth('JWT-auth'), RequirePermission(PORTAL_PERMISSION), UseGuards(PatientPortalGuard))
}
