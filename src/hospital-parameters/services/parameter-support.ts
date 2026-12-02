import { ConflictException, ForbiddenException } from '@nestjs/common'
import { ParameterActor } from '../interfaces/parameter.interface'

export type Row = Record<string, any>

export const isCode = (error: unknown, code: string): boolean => {
  const driver = (error as { driverError?: unknown })?.driverError ?? error
  return typeof driver === 'object' && driver !== null && 'code' in driver && (driver as { code?: string }).code === code
}

export const clean = (value: string | undefined | null): string | null => (value === undefined || value === null ? null : value.trim() || null)

/** Valor JSON para parámetro `$n::jsonb` (null → NULL de SQL). */
export const jsonParam = (value: unknown): string | null => (value === undefined || value === null ? null : JSON.stringify(value))

/** Un token con sede solo opera sobre su sede; sin sede en el token no hay restricción adicional. */
export function assertFacilityAccess(actor: ParameterActor, facilityId: string | null | undefined): void {
  if (facilityId && actor.facilityId && facilityId !== actor.facilityId) {
    throw new ForbiddenException('No tiene acceso a la sede indicada; cambie de sede para operar sobre ella')
  }
}

/** Serializa los cambios de un mismo parámetro y sede (el candado se libera al cerrar la transacción). */
export const LOCK_SQL = `SELECT pg_advisory_xact_lock(hashtextextended($1::text || ':' || coalesce($2::text, ''), 0))`

export const conflict = (message: string): ConflictException => new ConflictException(message)
