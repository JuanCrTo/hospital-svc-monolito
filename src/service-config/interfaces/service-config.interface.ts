import { FlagScope, PlatformModule, ServiceStatus, ServiceType } from '../constants/service-config.constants'

/** Actor: el hospital y la sede salen siempre del contexto autenticado. */
export interface ServiceConfigActor {
  userId: string
  tenantId: string
  facilityId: string
}

export interface ScheduleSlot {
  weekday: number
  opensAt: string
  closesAt: string
}

export interface ServiceSummary {
  id: string
  facilityId: string
  serviceType: ServiceType
  name: string
  repsCode: string | null
  status: ServiceStatus
  statusReason: string | null
  capacity: number | null
  requiresAuthorization: boolean
  platformModule: PlatformModule | null
  notes: string | null
  createdAt: Date
  updatedAt: Date
}

export interface ServiceDetail extends ServiceSummary {
  schedule: ScheduleSlot[]
}

export interface EffectiveModule {
  module: PlatformModule
  enabled: boolean
  /** De dónde sale el valor: valor por defecto (activo), bandera del hospital o bandera de la sede. */
  source: 'default' | 'hospital' | 'facility'
  reason: string | null
  changedAt: Date | null
}

export interface ModuleFlagView {
  id: string
  scope: FlagScope
  facilityId: string | null
  module: PlatformModule
  enabled: boolean
  reason: string | null
  updatedAt: Date
}
