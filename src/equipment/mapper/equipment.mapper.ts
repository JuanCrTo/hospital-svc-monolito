import { EquipmentDetail, EquipmentSummary } from '../interfaces/equipment.interface'
import { MedicalEquipment } from '../model/medical-equipment.entity'

export function mapEquipment(e: MedicalEquipment): EquipmentSummary {
  return {
    id: e.id,
    facilityId: e.facilityId,
    code: e.code,
    name: e.name,
    brand: e.brand,
    model: e.model,
    serialNumber: e.serialNumber,
    category: e.category,
    riskClass: e.riskClass,
    roomId: e.roomId,
    locationNotes: e.locationNotes,
    acquisitionDate: e.acquisitionDate,
    warrantyUntil: e.warrantyUntil,
    usefulLifeMonths: e.usefulLifeMonths,
    supplierId: e.supplierId,
    supplierName: e.supplierName,
    status: e.status,
    statusReason: e.statusReason,
    statusChangedAt: e.statusChangedAt,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt
  }
}

export function mapEquipmentDetail(e: MedicalEquipment): EquipmentDetail {
  return { ...mapEquipment(e), acquisitionCost: e.acquisitionCost, residualValue: e.residualValue, notes: e.notes }
}
