export const NOTIFICATION_TYPES = [
  'general',
  'appointment',
  'result',
  'billing',
  'payment',
  'authorization',
  'pqrs',
  'document',
  'referral',
  'procedure',
  'emergency',
  'follow_up',
  'medication'
] as const
export type NotificationType = (typeof NOTIFICATION_TYPES)[number]

export const NOTIFICATION_PRIORITIES = ['low', 'normal', 'high'] as const
export type NotificationPriority = (typeof NOTIFICATION_PRIORITIES)[number]
