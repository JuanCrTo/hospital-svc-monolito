/** Actor de las operaciones de equipos: el hospital y la sede salen siempre del contexto autenticado. */
export interface EquipmentActor {
  userId: string
  tenantId: string
  facilityId: string
}

export interface EquipmentDepreciation {
  equipmentId: string
  code: string
  asOf: string
  acquisitionDate: string
  usefulLifeMonths: number
  acquisitionCost: string
  residualValue: string
  depreciableAmount: string
  monthlyDepreciation: string
  monthsElapsed: number
  accumulatedDepreciation: string
  bookValue: string
  fullyDepreciated: boolean
  /** Si el equipo fue dado de baja, la depreciación se detiene en esa fecha. */
  cutoffDate: string
}

export interface EquipmentAlertItem {
  type: 'certification_expiring' | 'certification_expired' | 'warranty_expiring' | 'warranty_expired'
  equipmentId: string
  code: string
  name: string
  status: string
  facilityId: string
  kind: string | null
  certificateNumber: string | null
  dueDate: string | null
  daysRemaining: number | null
}

export interface EquipmentSummary {
  id: string
  facilityId: string
  code: string
  name: string
  brand: string
  model: string
  serialNumber: string
  category: string
  riskClass: string
  roomId: string | null
  locationNotes: string | null
  acquisitionDate: string
  warrantyUntil: string | null
  usefulLifeMonths: number
  supplierId: string | null
  supplierName: string | null
  status: string
  statusReason: string | null
  statusChangedAt: Date
  createdAt: Date
  updatedAt: Date
}

/** El detalle incluye los costos: su lectura se audita. */
export interface EquipmentDetail extends EquipmentSummary {
  acquisitionCost: string
  residualValue: string
  notes: string | null
}
