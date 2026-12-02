/**
 * Parámetros que el sistema lee por código. El hospital los define en /parameters con este código (tipo entero, alcance
 * hospital); mientras no los defina o el valor salga del rango se usa el defecto. Marcarlos como sensibles hace que su cambio
 * pase por la aprobación de una segunda persona.
 */
export interface KnownIntParameter {
  code: string
  /** Área funcional que lo lee (se muestra en la plantilla de /parameters). */
  area: string
  name: string
  description: string
  defaultValue: number
  min: number
  max: number
}

export const MEDICATION_REQUEST_DELIVERY_WINDOW: KnownIntParameter = {
  code: 'medication_request.delivery_window_days',
  area: 'Portal del paciente',
  name: 'Ventana de entrega de fórmulas por portal (días)',
  description:
    'Días desde la emisión de la fórmula en que el paciente puede pedir su entrega por el portal (la fórmula además debe estar activa). Por defecto 30, vigencia habitual de una fórmula ambulatoria.',
  defaultValue: 30,
  min: 1,
  max: 180
}

export const MEDICATION_REQUEST_RENEWAL_WINDOW: KnownIntParameter = {
  code: 'medication_request.renewal_window_days',
  area: 'Portal del paciente',
  name: 'Ventana de renovación de fórmulas por portal (días)',
  description:
    'Días desde la emisión de la fórmula (no anulada) en que el paciente puede pedir su renovación por el portal; más antiguas exigen consulta. Por defecto 90 (30 de vigencia + 60 de gracia).',
  defaultValue: 90,
  min: 1,
  max: 365
}

export const KNOWN_INT_PARAMETERS: KnownIntParameter[] = [MEDICATION_REQUEST_DELIVERY_WINDOW, MEDICATION_REQUEST_RENEWAL_WINDOW]
