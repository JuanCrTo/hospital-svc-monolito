/** Paciente autenticado en el portal, resuelto a partir del JWT (userId + tenantId). */
export interface PatientContext {
  patientId: string
  userId: string
  tenantId: string
  facilityId: string | null
}
