/** Estados de cama. `isolation` = ocupada con aislamiento (exige tipo). */
export const BED_STATUSES = ['available', 'occupied', 'isolation', 'cleaning', 'maintenance'] as const
export type BedStatus = (typeof BED_STATUSES)[number]

export const BED_ISOLATION_TYPES = ['contact', 'droplet', 'airborne', 'protective'] as const
export type BedIsolationType = (typeof BED_ISOLATION_TYPES)[number]

/**
 * Cambios manuales permitidos (PATCH /beds/:id/status). Ocupar y liberar una cama lo hacen solo
 * admisión, traslado y egreso; la BD valida además todas las transiciones (bed_status_guard).
 */
export const BED_MANUAL_TRANSITIONS: Record<BedStatus, BedStatus[]> = {
  available: ['maintenance'],
  occupied: ['isolation'],
  isolation: ['occupied', 'isolation'],
  cleaning: ['available', 'maintenance'],
  maintenance: ['available']
}

export const BED_OCCUPIED_STATUSES: BedStatus[] = ['occupied', 'isolation']
