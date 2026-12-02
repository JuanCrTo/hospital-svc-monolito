import { NotificationPriority, NotificationType } from '../constants/notification.constants'

export interface NotificationContent {
  type: NotificationType
  title: string
  body: string
  link?: string | null
  priority?: NotificationPriority
  /** Referencia al recurso que originó la notificación (factura, PQRS, etc.). */
  resourceType?: string | null
  resourceId?: string | null
  data?: Record<string, unknown> | null
}

export interface NotifyUserInput extends NotificationContent {
  tenantId: string
  recipientUserId: string
  patientId?: string | null
}

export interface NotifyPatientInput extends NotificationContent {
  tenantId: string
  patientId: string
}

export interface NotificationFilters {
  unreadOnly?: boolean
  type?: NotificationType
  limit: number
  offset: number
  /** Documentos del paciente cuyos avisos no se muestran (atenciones confidenciales, solo portal). */
  hiddenDocumentIds?: string[]
}
