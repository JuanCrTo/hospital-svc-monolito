export type SequenceScope = 'invoice' | 'payment' | 'pqrs' | 'authorization' | 'credit_note'

export interface SequenceFormat {
  prefix: string
  padding?: number
}

export interface NextSequenceResult {
  value: number
  period: string
  formatted: string
}
