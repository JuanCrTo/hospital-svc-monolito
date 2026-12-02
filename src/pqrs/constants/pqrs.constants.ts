export const PQRS_TYPES = ['peticion', 'queja', 'reclamo', 'sugerencia', 'felicitacion', 'denuncia'] as const
export type PqrsType = (typeof PQRS_TYPES)[number]

export const PQRS_STATUSES = ['radicada', 'en_tramite', 'respondida', 'cerrada', 'anulada'] as const
export type PqrsStatus = (typeof PQRS_STATUSES)[number]

/** Estados en los que la PQRS sigue abierta y cuenta el término de respuesta. */
export const PQRS_OPEN_STATUSES: PqrsStatus[] = ['radicada', 'en_tramite']

/** Estados en los que aún se admiten mensajes en el hilo. */
export const PQRS_CONVERSATION_STATUSES: PqrsStatus[] = ['radicada', 'en_tramite', 'respondida']

export const PQRS_CHANNELS = ['portal', 'presencial', 'telefono', 'email'] as const
export type PqrsChannel = (typeof PQRS_CHANNELS)[number]

export const PQRS_PRIORITIES = ['normal', 'alta'] as const
export type PqrsPriority = (typeof PQRS_PRIORITIES)[number]

export const PQRS_AUTHOR_TYPES = ['patient', 'staff'] as const
export type PqrsAuthorType = (typeof PQRS_AUTHOR_TYPES)[number]

/** Término de respuesta en días hábiles (Ley 1755 de 2015: regla general de 15 días). */
export const PQRS_RESPONSE_BUSINESS_DAYS: Record<PqrsType, number> = {
  peticion: 15,
  queja: 15,
  reclamo: 15,
  sugerencia: 15,
  felicitacion: 15,
  denuncia: 15
}

export const PQRS_NUMBER_PREFIX = 'PQRS'
