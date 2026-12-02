import { BackgroundStatus, BackgroundType } from '../constants/clinical-background.constants'

/** Datos gineco-obstétricos estructurados (fórmula G-P-A-C, FUM, etc.). */
export interface ObstetricData {
  gravidity?: number
  parity?: number
  abortions?: number
  cesareans?: number
  ectopic?: number
  livingChildren?: number
  menarcheAge?: number
  lastMenstrualPeriod?: string
  menopauseAge?: number
  contraceptiveMethod?: string
}

export interface BackgroundFilters {
  type?: BackgroundType
  status?: BackgroundStatus
  includeVoided?: boolean
}

/** Actor del personal asistencial que realiza la operación. */
export interface BackgroundActor {
  userId: string
  tenantId: string
}
