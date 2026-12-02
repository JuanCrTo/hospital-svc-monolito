/** Actor de mantenimiento: hospital y sede salen siempre del contexto autenticado. */
export interface MaintenanceActor {
  userId: string
  tenantId: string
  facilityId: string
}

export interface ChecklistItemInput {
  description: string
  isRequired?: boolean
}
