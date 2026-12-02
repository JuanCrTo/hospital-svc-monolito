/** Tipos de antecedente según la estructura de historia clínica (Res. 1995 de 1999). */
export const BACKGROUND_TYPES = [
  'patologico',
  'quirurgico',
  'traumatico',
  'farmacologico',
  'toxico',
  'gineco_obstetrico',
  'familiar',
  'transfusional',
  'inmunologico',
  'psicosocial',
  'otro'
] as const
export type BackgroundType = (typeof BACKGROUND_TYPES)[number]

export const BACKGROUND_STATUSES = ['activo', 'resuelto', 'inactivo'] as const
export type BackgroundStatus = (typeof BACKGROUND_STATUSES)[number]

/** Parentesco (solo antecedentes familiares). */
export const BACKGROUND_RELATIONSHIPS = [
  'padre',
  'madre',
  'hermano',
  'hijo',
  'abuelo_paterno',
  'abuela_paterna',
  'abuelo_materno',
  'abuela_materna',
  'tio',
  'primo',
  'otro'
] as const
export type BackgroundRelationship = (typeof BACKGROUND_RELATIONSHIPS)[number]

/** Sustancia (solo antecedentes tóxicos). */
export const TOXIC_SUBSTANCES = ['tabaco', 'alcohol', 'sustancias_psicoactivas', 'exposicion_ocupacional', 'otro'] as const
export type ToxicSubstance = (typeof TOXIC_SUBSTANCES)[number]

export const BACKGROUND_AUDIT_RESOURCE = 'patient_background'
