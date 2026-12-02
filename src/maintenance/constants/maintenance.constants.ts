export const MAINTENANCE_PERMISSIONS = {
  READ: 'maintenance:read',
  WRITE: 'maintenance:write',
  APPROVE: 'maintenance:approve',
  REQUEST: 'maintenance:request'
} as const

export const FREQUENCY_UNITS = ['days', 'months'] as const
export const ORDER_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const
export const ORDER_STATUSES = ['requested', 'scheduled', 'in_progress', 'completed', 'cancelled'] as const
export const ORDER_TYPES = ['preventive', 'corrective'] as const
export const PLAN_STATUSES = ['active', 'inactive'] as const

export const MAX_EXPORT_ROWS = 5000
export const DEFAULT_PAGE_SIZE = 50
export const MAX_PAGE_SIZE = 200
export const ORDER_CODE_SCOPE = 'maintenance_order'
