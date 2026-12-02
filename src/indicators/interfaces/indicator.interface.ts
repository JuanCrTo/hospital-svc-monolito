import { IndicatorSource } from '../constants/indicator.constants'

export interface IndicatorActor {
  userId: string
  tenantId: string
  facilityId: string
}

export type Direction = 'higher' | 'lower'
export type TrafficLight = 'green' | 'yellow' | 'red' | 'no_data' | 'no_target'

export interface SourceResult {
  value: number | null
  numerator: number | null
  denominator: number | null
}

export interface SourceInfo {
  code: IndicatorSource
  description: string
  unit: 'percent' | 'hours' | 'count' | 'ratio'
  suggestedDirection: Direction
  financial: boolean
  /** Tablas opcionales que debe haber (se comprueban con to_regclass al calcular). */
  requires: string[]
}

export type Row = Record<string, unknown>
