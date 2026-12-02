export const TIMELINE_EVENT_TYPES = [
  'appointment',
  'encounter',
  'clinical_note',
  'diagnosis',
  'vital_sign',
  'order',
  'lab_result',
  'imaging_study',
  'prescription',
  'admission',
  'follow_up_plan',
  'follow_up_task'
] as const
export type TimelineEventType = (typeof TIMELINE_EVENT_TYPES)[number]

export const TIMELINE_DEFAULT_LIMIT = 200
export const TIMELINE_MAX_LIMIT = 1000
/** Longitud máxima del resumen de cada evento. */
export const TIMELINE_SUMMARY_LENGTH = 200
