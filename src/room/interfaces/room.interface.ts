/** Actor de las operaciones de consultorios: el hospital y la sede salen siempre del contexto autenticado. */
export interface RoomActor {
  userId: string
  tenantId: string
  facilityId: string
}

export interface RoomWindow {
  scheduleId: string
  providerId: string
  date: string
  startsAt: string
  endsAt: string
  busy: Array<{ appointmentId: string; providerId: string; status: string; startsAt: string; endsAt: string }>
  free: Array<{ startsAt: string; endsAt: string }>
}

export interface RoomAvailability {
  roomId: string
  status: string
  timezone: string
  from: string
  to: string
  /** Franjas de las agendas activas del consultorio con lo ocupado y lo libre (solo futuro y solo si el consultorio está activo). */
  windows: RoomWindow[]
  /** Todas las citas activas del consultorio en el rango, también las que caen fuera de una agenda. */
  appointments: Array<{ appointmentId: string; providerId: string; status: string; startsAt: string; endsAt: string }>
}

export interface RoomUtilization {
  from: string
  to: string
  timezone: string
  rooms: Array<{
    roomId: string
    code: string
    name: string
    status: string
    weeks: Array<{ weekStart: string; availableMinutes: number; bookedMinutes: number; utilizationPct: number | null }>
    totals: { availableMinutes: number; bookedMinutes: number; utilizationPct: number | null }
  }>
}
