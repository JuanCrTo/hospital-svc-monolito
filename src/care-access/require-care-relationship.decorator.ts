import { applyDecorators, SetMetadata, UseGuards, UseInterceptors } from '@nestjs/common'
import { ApiHeader } from '@nestjs/swagger'
import { ACCESS_REASON_HEADER, CARE_RELATIONSHIP_PARAM_KEY } from './care-access.constants'
import { CareRelationshipTarget } from './care-resource.constants'
import { CareRelationshipGuard } from './care-relationship.guard'
import { CareReadAuditInterceptor } from './care-read-audit.interceptor'

/**
 * Exige relación de atención con el paciente del recurso.
 * - `@RequireCareRelationship()` → parámetro de ruta `patientId`.
 * - `@RequireCareRelationship({ resource: 'encounter' })` → parámetro `id` de un encuentro.
 * Toda lectura (GET) exitosa queda en audit_logs como READ del paciente.
 * - `@RequireCareRelationship({ source: 'query' })` → `?patientId=` en listados (solo si se envía).
 */
export function RequireCareRelationship(target: CareRelationshipTarget | string = {}) {
  const normalized: CareRelationshipTarget = typeof target === 'string' ? { name: target } : target
  return applyDecorators(
    SetMetadata(CARE_RELATIONSHIP_PARAM_KEY, normalized),
    UseGuards(CareRelationshipGuard),
    UseInterceptors(CareReadAuditInterceptor),
    ApiHeader({
      name: ACCESS_REASON_HEADER,
      required: false,
      description: 'Motivo de acceso de emergencia (break-the-glass) cuando no hay relación de atención con el paciente; queda auditado'
    })
  )
}
