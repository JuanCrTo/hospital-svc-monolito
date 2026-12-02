import { ModuleFlagView, ScheduleSlot, ServiceDetail, ServiceSummary } from '../interfaces/service-config.interface'
import { HospitalServiceSchedule } from '../model/hospital-service-schedule.entity'
import { HospitalService } from '../model/hospital-service.entity'
import { ModuleFlag } from '../model/module-flag.entity'

export function mapService(s: HospitalService): ServiceSummary {
  return {
    id: s.id,
    facilityId: s.facilityId,
    serviceType: s.serviceType,
    name: s.name,
    repsCode: s.repsCode,
    status: s.status,
    statusReason: s.statusReason,
    capacity: s.capacity,
    requiresAuthorization: s.requiresAuthorization,
    platformModule: s.platformModule,
    notes: s.notes,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt
  }
}

export function mapSlot(slot: HospitalServiceSchedule): ScheduleSlot {
  return { weekday: slot.weekday, opensAt: slot.opensAt.slice(0, 5), closesAt: slot.closesAt.slice(0, 5) }
}

export function mapServiceDetail(s: HospitalService, schedule: HospitalServiceSchedule[]): ServiceDetail {
  return { ...mapService(s), schedule: schedule.map(mapSlot) }
}

export function mapFlag(f: ModuleFlag): ModuleFlagView {
  return {
    id: f.id,
    scope: f.facilityId ? 'facility' : 'hospital',
    facilityId: f.facilityId,
    module: f.module,
    enabled: f.enabled,
    reason: f.reason,
    updatedAt: f.updatedAt
  }
}
