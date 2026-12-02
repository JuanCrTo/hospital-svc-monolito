/** Modalidades de contratación (Decreto 441 de 2022). */
export const AGREEMENT_MODALITIES = ['evento', 'capitacion', 'pgp', 'paquete', 'otro'] as const
export type AgreementModality = (typeof AGREEMENT_MODALITIES)[number]

/** Régimen / tipo de población cubierta. */
export const AGREEMENT_REGIMES = ['contributivo', 'subsidiado', 'otro'] as const
export type AgreementRegime = (typeof AGREEMENT_REGIMES)[number]

/** Manual tarifario base. */
export const TARIFF_MANUALS = ['soat', 'iss_2001', 'iss_2004', 'propio'] as const
export type TariffManual = (typeof TARIFF_MANUALS)[number]

/** Estados persistidos. */
export const AGREEMENT_STATUSES = ['borrador', 'vigente', 'suspendido', 'terminado'] as const
export type AgreementStatus = (typeof AGREEMENT_STATUSES)[number]

/** Estado efectivo: incluye 'vencido' (calculado cuando un vigente pasó su fecha final). */
export const AGREEMENT_EFFECTIVE_STATUSES = [...AGREEMENT_STATUSES, 'vencido'] as const
export type AgreementEffectiveStatus = (typeof AGREEMENT_EFFECTIVE_STATUSES)[number]

/** Máquina de estados. */
export const AGREEMENT_TRANSITIONS: Record<AgreementStatus, AgreementStatus[]> = {
  borrador: ['vigente'],
  vigente: ['suspendido', 'terminado'],
  suspendido: ['vigente', 'terminado'],
  terminado: []
}

/** Estados en los que se pueden editar condiciones y tarifas. */
export const AGREEMENT_EDITABLE_STATUSES: AgreementStatus[] = ['borrador', 'vigente', 'suspendido']

export const TARIFF_SERVICE_TYPES = ['procedimiento', 'consulta', 'medicamento', 'insumo', 'estancia', 'paquete'] as const
export type TariffServiceType = (typeof TARIFF_SERVICE_TYPES)[number]

export const TARIFF_CODE_SYSTEMS = ['cups', 'cum', 'interno'] as const
export type TariffCodeSystem = (typeof TARIFF_CODE_SYSTEMS)[number]

export const AGREEMENT_EXPIRING_DEFAULT_DAYS = 60
