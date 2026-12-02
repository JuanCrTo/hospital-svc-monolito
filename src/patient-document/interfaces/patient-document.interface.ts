import { PatientDocumentCategory, PatientDocumentSource } from '../constants/patient-document.constants'

export interface UploadPatientDocumentInput {
  tenantId: string
  patientId: string
  uploadedBy: string
  source: PatientDocumentSource
  category: PatientDocumentCategory
  title: string
  description?: string | null
  encounterId?: string | null
  invoiceId?: string | null
  glosaId?: string | null
  serviceAuthorizationId?: string | null
}

export interface PatientDocumentFilters {
  category?: PatientDocumentCategory
  encounterId?: string
  invoiceId?: string
  glosaId?: string
  serviceAuthorizationId?: string
}

export interface PatientDocumentListOptions {
  /** Solo soportes de facturación (rutas de Facturación/Glosas/Autorizaciones); si no, se excluyen. */
  billingSupports?: boolean
  /** Categorías de soporte que el usuario puede ver (según sus permisos de módulo). */
  allowedCategories?: readonly PatientDocumentCategory[]
  /** Lectura desde el portal: excluye lo que el hospital cargó en atenciones confidenciales. */
  portal?: boolean
}
