export const REFERRAL_TYPES = ['interna', 'externa'] as const
export type ReferralType = (typeof REFERRAL_TYPES)[number]

export const REFERRAL_PRIORITIES = ['rutinaria', 'prioritaria', 'urgente', 'vital'] as const
export type ReferralPriority = (typeof REFERRAL_PRIORITIES)[number]

export const REFERRAL_STATUSES = ['borrador', 'enviada', 'aceptada', 'rechazada', 'atendida', 'cerrada', 'cancelada'] as const
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number]

/** Máquina de estados: transiciones permitidas desde cada estado. */
export const REFERRAL_TRANSITIONS: Record<ReferralStatus, ReferralStatus[]> = {
  borrador: ['enviada', 'cancelada'],
  enviada: ['aceptada', 'rechazada', 'cancelada'],
  aceptada: ['atendida', 'cerrada', 'cancelada'],
  rechazada: ['cerrada'],
  atendida: ['cerrada'],
  cerrada: [],
  cancelada: []
}

/** Estados desde los que se admite registrar la contrarreferencia (cierra el ciclo). */
export const REFERRAL_COUNTER_REFERENCE_STATUSES: ReferralStatus[] = ['aceptada', 'atendida']

/** Estados no visibles en el portal del paciente. */
export const REFERRAL_PORTAL_HIDDEN_STATUSES: ReferralStatus[] = ['borrador']

export const REFERRAL_SEQUENCE_SCOPE = 'referral'
export const REFERRAL_NUMBER_PREFIX = 'REM'
export const REFERRAL_NUMBER_PADDING = 6
