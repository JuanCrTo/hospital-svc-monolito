/** Motivos de ajuste de inventario (catálogo; la BD los valida en stock_movements.reason_code). */
export const STOCK_ADJUSTMENT_REASONS = ['vencimiento', 'averia', 'conteo_fisico', 'perdida', 'devolucion_proveedor', 'devolucion_paciente'] as const
export type StockAdjustmentReason = (typeof STOCK_ADJUSTMENT_REASONS)[number]

/** Movimientos que se registran a mano. `dispense` y `reversal` solo los genera el sistema (dispensación/devolución). */
export const MANUAL_MOVEMENT_TYPES = ['receipt', 'adjustment'] as const
export type ManualMovementType = (typeof MANUAL_MOVEMENT_TYPES)[number]

/** Bajas (ajustes negativos) de más unidades que esto requieren aprobación de otra persona (INVENTORY_ADJUSTMENT_APPROVAL_THRESHOLD). */
export const DEFAULT_ADJUSTMENT_APPROVAL_THRESHOLD = 10

export const INVENTORY_APPROVE_PERMISSION = 'inventory:approve'
