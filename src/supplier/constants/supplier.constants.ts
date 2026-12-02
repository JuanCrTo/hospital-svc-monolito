export const SUPPLIER_TYPES = ['medicamentos', 'insumos', 'equipos', 'servicios'] as const
export type SupplierType = (typeof SUPPLIER_TYPES)[number]

export const SUPPLIER_STATUSES = ['active', 'inactive', 'blocked'] as const
export type SupplierStatus = (typeof SUPPLIER_STATUSES)[number]

export const SUPPLIER_DOCUMENT_TYPES = ['rut', 'camara_comercio', 'invima', 'habilitacion', 'certificado_bancario', 'poliza', 'otro'] as const
export const SUPPLIER_BANK_ACCOUNT_TYPES = ['ahorros', 'corriente'] as const

export const SUPPLIER_PERMISSIONS = {
  READ: 'supplier:read',
  WRITE: 'supplier:write',
  STATUS: 'supplier:status',
  EVALUATE: 'supplier:evaluate',
  BANKING: 'supplier:banking'
} as const

export const SUPPLIER_SEQUENCE_SCOPE = 'supplier'
export const SUPPLIER_SEQUENCE_PERIOD = 'all'
export const SUPPLIER_CODE_PREFIX = 'PRV'
export const SUPPLIER_CODE_PADDING = 6

export const DEFAULT_EXPIRY_ALERT_DAYS = 30
export const MAX_EXPIRY_ALERT_DAYS = 365
export const MAX_SUPPLIER_PAGE_SIZE = 200
export const MAX_SUPPLIER_EXPORT_ROWS = 20000
