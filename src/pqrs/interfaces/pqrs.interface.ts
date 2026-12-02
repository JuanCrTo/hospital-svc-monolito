import { PqrsAuthorType, PqrsChannel, PqrsPriority, PqrsStatus, PqrsType } from '../constants/pqrs.constants'

export interface PqrsFilters {
  patientId?: string
  status?: PqrsStatus
  type?: PqrsType
  assignedTo?: string
  overdueOnly?: boolean
}

export interface FilePqrsInput {
  tenantId: string
  patientId: string
  createdBy: string
  channel: PqrsChannel
  type: PqrsType
  subject: string
  description: string
  facilityId?: string | null
  priority?: PqrsPriority
}

export interface PqrsActor {
  userId: string
  tenantId: string
  authorType: PqrsAuthorType
  /** Presente cuando el actor es el paciente: restringe el acceso a sus propias PQRS. */
  patientId?: string
}
