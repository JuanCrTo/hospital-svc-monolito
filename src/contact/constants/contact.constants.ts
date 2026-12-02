export const CONTACT_CHANNEL_TYPES = [
  'emergency',
  'ambulance',
  'appointments',
  'general',
  'billing',
  'pqrs',
  'pharmacy',
  'laboratory',
  'whatsapp',
  'email'
] as const
export type ContactChannelType = (typeof CONTACT_CHANNEL_TYPES)[number]

export const CONTACT_CHANNEL_STATUSES = ['active', 'inactive'] as const
export type ContactChannelStatus = (typeof CONTACT_CHANNEL_STATUSES)[number]

export const EMERGENCY_CONTACT_RELATIONSHIPS = [
  'spouse',
  'partner',
  'parent',
  'child',
  'sibling',
  'relative',
  'friend',
  'caregiver',
  'legal_guardian',
  'other'
] as const
export type EmergencyContactRelationship = (typeof EMERGENCY_CONTACT_RELATIONSHIPS)[number]

export const MAX_EMERGENCY_CONTACTS = 5

/** Línea nacional de emergencias en Colombia; se muestra siempre en la vista de emergencias. */
export const NATIONAL_EMERGENCY_NUMBER = '123'

export const EMERGENCY_GUIDANCE =
  'Si presentas dolor en el pecho, dificultad para respirar, pérdida de conciencia, sangrado abundante o signos de ACV, ' +
  'llama inmediatamente a la línea de emergencias o acude al servicio de urgencias más cercano. No uses el portal para emergencias.'
