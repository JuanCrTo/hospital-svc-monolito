/**
 * Qué parte de la historia clínica ve el paciente en el portal.
 *
 * - Solo atenciones CERRADAS: una atención abierta aún se está documentando (notas, diagnósticos presuntivos)
 *   y su contenido puede cambiar antes del cierre del profesional.
 * - Notas: solo la nota de egreso/epicrisis (resumen dirigido también al paciente). Las notas de evolución e ingreso
 *   son razonamiento clínico interno y pueden contener información aportada por terceros (acompañantes, familiares).
 * - Documentos: solo incapacidades y epicrisis cargadas por el personal (soporte oficial), no anuladas.
 */
export const VISIBLE_ENCOUNTER_STATUS = 'closed'
export const VISIBLE_NOTE_TYPES = ['discharge'] as const
export const VISIBLE_DOCUMENT_CATEGORIES = ['disability_certificate', 'discharge_summary'] as const
export const VISIBLE_DOCUMENT_SOURCE = 'staff'
