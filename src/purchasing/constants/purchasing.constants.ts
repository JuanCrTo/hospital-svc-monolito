export const PURCHASING_PERMISSIONS = {
  READ: 'purchase:read',
  WRITE: 'purchase:write',
  APPROVE: 'purchase:approve',
  RECEIVE: 'purchase:receive'
} as const

export const REQUEST_STATUSES = ['pending', 'ordered', 'cancelled'] as const
export const ORDER_STATUSES = ['pending_approval', 'approved', 'partially_received', 'received', 'closed', 'cancelled'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]

export const PURCHASE_SEQUENCES = {
  request: ['purchase_request', 'SC'],
  order: ['purchase_order', 'OC'],
  receipt: ['purchase_receipt', 'RC']
} as const
export const PURCHASE_NUMBER_PADDING = 6
export const MAX_EXPORT_ROWS = 5000
