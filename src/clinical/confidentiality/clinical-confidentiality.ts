/**
 * Marca de confidencialidad de diagnósticos y notas clínicas (solo afecta al PORTAL DEL PACIENTE).
 *
 * - `true`: no se muestra en «Mi historia clínica» del portal. El personal autorizado lo sigue viendo igual y el
 *   paciente puede pedir copia completa de su historia por el canal formal (Res. 1995/1999, art. 14).
 * - `false`: visible en el portal.
 * - `null`: registro anterior a la marca (legado). El portal aplica la regla por defecto (códigos CIE-10 sensibles)
 *   sin tocar la fila, que es inmutable.
 *
 * La regla por defecto (salud mental F00–F99, VIH, violencia sexual) propone la marca al registrar un diagnóstico si
 * el profesional no la indica; él puede desmarcarla. Se configura con `CLINICAL_CONFIDENTIAL_ICD10_PREFIXES`
 * (prefijos separados por coma; cadena vacía desactiva la regla).
 */
export const DEFAULT_CONFIDENTIAL_ICD10_PREFIXES = [
  'F', // Trastornos mentales y del comportamiento (F00–F99)
  'B20',
  'B21',
  'B22',
  'B23',
  'B24', // Enfermedad por VIH
  'Z21', // Estado de infección asintomática por VIH
  'R75', // Evidencia de laboratorio de VIH
  'T74.2', // Abuso sexual
  'Y05', // Agresión sexual con fuerza corporal
  'Z04.4' // Examen y observación consecutivos a denuncia de violación
]

export function confidentialIcd10Prefixes(): string[] {
  const raw = process.env.CLINICAL_CONFIDENTIAL_ICD10_PREFIXES
  if (raw === undefined) return DEFAULT_CONFIDENTIAL_ICD10_PREFIXES
  return raw
    .split(',')
    .map(p => p.trim().toUpperCase())
    .filter(Boolean)
}

/** true si el código CIE-10 cae en la regla por defecto de confidencialidad. */
export function isDefaultConfidentialCode(code: string): boolean {
  const normalized = code.trim().toUpperCase()
  const compact = normalized.replace('.', '')
  return confidentialIcd10Prefixes().some(prefix => normalized.startsWith(prefix) || compact.startsWith(prefix.replace('.', '')))
}

/** Marca efectiva para el portal: la explícita o, en registros legados (null), la regla por defecto. */
export function isDiagnosisHiddenFromPortal(diagnosis: { code: string; confidential: boolean | null }): boolean {
  return diagnosis.confidential ?? isDefaultConfidentialCode(diagnosis.code)
}

/** Aviso genérico del portal: no revela qué ni cuánto se ocultó. */
export const PORTAL_RESTRICTED_NOTICE = 'Parte de tu información solo se entrega por solicitud en el hospital.'

/**
 * Motivo genérico que el portal muestra en lugar del real cuando la atención tiene un diagnóstico confidencial: el
 * motivo («consulta psiquiatría», «control VIH») delataría el tema.
 */
export const PORTAL_GENERIC_ENCOUNTER_REASON = 'Atención médica'

/** Diagnóstico mínimo para decidir si una atención es confidencial en el portal. */
export interface EncounterDiagnosisFlag {
  encounterId: string
  code: string
  confidential: boolean | null
}

/** Atenciones con al menos un diagnóstico vigente oculto del portal (explícito o regla por defecto en legados). */
export function sensitiveEncounterIdsFrom(diagnoses: EncounterDiagnosisFlag[]): Set<string> {
  return new Set(diagnoses.filter(d => isDiagnosisHiddenFromPortal(d)).map(d => d.encounterId))
}

/** Motivo que puede ver el paciente: el real o, si la atención es confidencial, uno genérico. */
export function portalEncounterReason(encounter: { id: string; reason: string | null }, sensitive: Set<string>): string | null {
  return sensitive.has(encounter.id) ? PORTAL_GENERIC_ENCOUNTER_REASON : encounter.reason
}

/**
 * Marca por defecto de una nota NUEVA (no enmienda) cuando el profesional no la indica: confidencial si la atención ya
 * tiene un diagnóstico confidencial vigente, para que una evolución o egreso no delate lo que el diagnóstico oculta.
 */
export function defaultNoteConfidentiality(encounterDiagnoses: Array<{ code: string; confidential: boolean | null }>): boolean {
  return encounterDiagnoses.some(d => isDiagnosisHiddenFromPortal(d))
}

interface QueryRunnerLike {
  query(sql: string, params?: unknown[]): Promise<unknown>
}

/**
 * Atenciones confidenciales del paciente, para filtrar los canales del portal (motivo, documentos, fórmulas,
 * laboratorio, imágenes). Usa la versión vigente de cada diagnóstico (no las enmendadas). Debe ejecutarse con el
 * mismo manager/contexto RLS de la petición.
 */
export async function loadSensitiveEncounterIds(manager: QueryRunnerLike, tenantId: string, patientId: string): Promise<Set<string>> {
  const rows = (await manager.query(
    `SELECT d."encounter_id" AS "encounterId", d."code" AS "code", d."confidential" AS "confidential"
       FROM "diagnoses" d
       JOIN "encounters" e ON e."id" = d."encounter_id" AND e."tenant_id" = d."tenant_id"
      WHERE d."tenant_id" = $1 AND e."patient_id" = $2
        AND NOT EXISTS (SELECT 1 FROM "diagnoses" newer WHERE newer."amends_diagnosis_id" = d."id")`,
    [tenantId, patientId]
  )) as EncounterDiagnosisFlag[]
  return sensitiveEncounterIdsFrom(rows)
}

/**
 * Documento visible en el portal: los que cargó el hospital en una atención confidencial (epicrisis, incapacidades,
 * consentimientos...) no se entregan; los que cargó el propio paciente siempre los ve.
 */
export function isPortalVisibleDocument(doc: { encounterId: string | null; source: string }, sensitive: Set<string>): boolean {
  return doc.source === 'patient' || !doc.encounterId || !sensitive.has(doc.encounterId)
}

/**
 * Documentos que el hospital cargó en atenciones confidenciales del paciente: sus avisos del portal se ocultan (el
 * aviso se emite al cargar y la atención puede volverse confidencial después; su título delataría el tema).
 */
export async function loadHiddenPortalDocumentIds(manager: QueryRunnerLike, tenantId: string, patientId: string): Promise<string[]> {
  const sensitive = await loadSensitiveEncounterIds(manager, tenantId, patientId)
  if (sensitive.size === 0) return []
  const rows = (await manager.query(
    `SELECT "id" FROM "patient_documents"
      WHERE "tenant_id" = $1 AND "patient_id" = $2 AND "source" <> 'patient' AND "encounter_id" = ANY($3::uuid[])`,
    [tenantId, patientId, [...sensitive]]
  )) as Array<{ id: string }>
  return rows.map(r => r.id)
}
