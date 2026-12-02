/**
 * Recursos clínicos cuyo paciente se resuelve a partir de su id (rutas que no llevan `patientId`).
 * Cada consulta devuelve `patient_id` y SIEMPRE filtra por `tenant_id` ($2), además de la RLS.
 */
export const CARE_RESOURCE_PATIENT_SQL = {
  encounter: 'SELECT "patient_id" FROM "encounters" WHERE "id" = $1 AND "tenant_id" = $2',
  order: 'SELECT "patient_id" FROM "clinical_orders" WHERE "id" = $1 AND "tenant_id" = $2',
  prescription: 'SELECT "patient_id" FROM "prescriptions" WHERE "id" = $1 AND "tenant_id" = $2',
  admission: 'SELECT "patient_id" FROM "admissions" WHERE "id" = $1 AND "tenant_id" = $2',
  nursing_note:
    'SELECT a."patient_id" FROM "nursing_notes" n JOIN "admissions" a ON a."id" = n."admission_id" WHERE n."id" = $1 AND n."tenant_id" = $2',
  procedure: 'SELECT "patient_id" FROM "procedures" WHERE "id" = $1 AND "tenant_id" = $2',
  referral: 'SELECT "patient_id" FROM "referrals" WHERE "id" = $1 AND "tenant_id" = $2',
  emergency_visit: 'SELECT "patient_id" FROM "emergency_visits" WHERE "id" = $1 AND "tenant_id" = $2',
  follow_up_plan: 'SELECT "patient_id" FROM "follow_up_plans" WHERE "id" = $1 AND "tenant_id" = $2',
  follow_up_task: 'SELECT "patient_id" FROM "follow_up_tasks" WHERE "id" = $1 AND "tenant_id" = $2',
  lab_specimen:
    'SELECT o."patient_id" FROM "lab_specimens" s JOIN "clinical_orders" o ON o."id" = s."order_id" WHERE s."id" = $1 AND s."tenant_id" = $2',
  lab_result: 'SELECT o."patient_id" FROM "lab_results" r JOIN "clinical_orders" o ON o."id" = r."order_id" WHERE r."id" = $1 AND r."tenant_id" = $2'
} as const

export type CareResource = keyof typeof CARE_RESOURCE_PATIENT_SQL

export interface CareRelationshipTarget {
  /** De dónde sale el identificador: parámetro de ruta (por defecto) o query string. */
  source?: 'param' | 'query'
  /** Nombre del parámetro (por defecto `patientId`, o `id` cuando se indica `resource`). */
  name?: string
  /** Si se indica, el identificador es de este recurso y el paciente se resuelve en la base. */
  resource?: CareResource
}
