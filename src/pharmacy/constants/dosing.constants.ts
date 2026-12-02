import { ValueTransformer } from 'typeorm'

export const ADMINISTRATION_ROUTES = [
  'oral',
  'sublingual',
  'intravenosa',
  'intramuscular',
  'subcutanea',
  'topica',
  'transdermica',
  'inhalada',
  'nasal',
  'oftalmica',
  'otica',
  'rectal',
  'vaginal'
] as const
export type AdministrationRoute = (typeof ADMINISTRATION_ROUTES)[number]

/** Justificación mínima para superar la dosis máxima diaria o duplicar un principio activo. */
export const DOSING_OVERRIDE_MIN_LENGTH = 20

/** numeric de PostgreSQL llega como string: se expone como number. */
export const numericTransformer: ValueTransformer = {
  to: (value: number | null | undefined) => value,
  from: (value: string | null) => (value === null || value === undefined ? null : Number(value))
}
