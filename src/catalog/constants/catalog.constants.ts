export const CATALOG_PERMISSIONS = {
  READ: 'catalog:read',
  WRITE: 'catalog:write'
} as const

/** Código de ítem por defecto (el mismo CHECK de la tabla); cada tipo puede ser más estricto con su propio patrón. */
export const DEFAULT_CODE_PATTERN = '^[A-Z0-9][A-Z0-9_.-]{0,39}$'
export const CATALOG_TYPE_CODE_PATTERN = /^[a-z][a-z0-9_]{1,49}$/
export const RESERVED_TYPE_CODES = ['types']

export const MAX_CATALOG_PAGE_SIZE = 200
export const MAX_CATALOG_EXPORT_ROWS = 20000
/** El cuerpo JSON de Express admite ~100 KB: la importación se limita por debajo de ese tope. */
export const MAX_IMPORT_CSV_CHARS = 90000
export const MAX_IMPORT_ROWS = 1000
export const MAX_IMPORT_ERRORS_REPORTED = 25

export const IMPORT_COLUMNS = ['code', 'name', 'description', 'sort_order', 'valid_from', 'valid_to'] as const
export const EXPORT_COLUMNS = ['code', 'name', 'description', 'sort_order', 'valid_from', 'valid_to', 'is_active', 'scope'] as const
