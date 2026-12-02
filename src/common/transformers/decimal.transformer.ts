import { ValueTransformer } from 'typeorm'

/** Convierte columnas numeric de PostgreSQL (que llegan como string) a number. */
export const decimalTransformer: ValueTransformer = {
  to: (value: number | null | undefined): number | null | undefined => value,
  from: (value: string | null): number | null => (value === null || value === undefined ? null : Number(value))
}
