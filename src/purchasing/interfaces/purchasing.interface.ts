/** Actor de Compras: el hospital y la sede salen siempre del contexto autenticado. */
export interface PurchasingActor {
  userId: string
  tenantId: string
  facilityId: string
}
