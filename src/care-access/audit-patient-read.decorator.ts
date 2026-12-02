import { applyDecorators, SetMetadata, UseInterceptors } from '@nestjs/common'
import { AUDIT_PATIENT_READ_KEY, AuditPatientReadTarget } from './care-access.constants'
import { CareReadAuditInterceptor } from './care-read-audit.interceptor'

/**
 * Audita la lectura de datos de pacientes en rutas que no exigen relación de atención
 * (p. ej. admisiones buscando un paciente). `search` registra filtros y número de resultados.
 */
export function AuditPatientRead(target: AuditPatientReadTarget = { mode: 'byId' }) {
  return applyDecorators(SetMetadata(AUDIT_PATIENT_READ_KEY, target), UseInterceptors(CareReadAuditInterceptor))
}
