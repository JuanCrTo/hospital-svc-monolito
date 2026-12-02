import { AgreementEffectiveStatus, AgreementModality, AgreementRegime } from '../constants/agreement.constants'

/** Actor administrativo que opera convenios. */
export interface AgreementActor {
  userId: string
  tenantId: string
  facilityId: string | null
}

export interface AgreementFilters {
  payerId?: string
  modality?: AgreementModality
  regime?: AgreementRegime
  status?: AgreementEffectiveStatus
  search?: string
  page?: number
  limit?: number
}

/** Parámetros del cotizador (consumido también por facturación). */
export interface AgreementQuoteParams {
  payerId: string
  serviceCode: string
  date?: string
  facilityId?: string
}
