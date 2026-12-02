import { DRUG_CLASSES, DrugClass } from '../constants/drug-classes.constants'

export type DrugClassMatchType = 'drug_class' | 'related_class'

export interface DrugClassMatch {
  matchType: DrugClassMatchType
  /** Familia en la que se registró la alergia (p. ej. penicilinas). */
  allergyClass: DrugClass
  /** Familia del medicamento prescrito (p. ej. cefalosporinas). */
  medicationClass: DrugClass
}

const BY_CODE = new Map(DRUG_CLASSES.map(drugClass => [drugClass.code, drugClass]))

/** Minúsculas, sin tildes y con cualquier separador (+, /, -, comas) convertido en espacio. */
export const normalizeDrugText = (value: string | null | undefined): string =>
  (value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Coincidencia por palabras completas: "amoxicilina trihidrato" contiene "amoxicilina"; "cefalexina" no contiene "cef". */
const containsPhrase = (text: string, phrase: string): boolean => {
  const normalized = normalizeDrugText(phrase)
  return !!normalized && ` ${text} `.includes(` ${normalized} `)
}

/** Familias a las que pertenece un texto (sustancia alérgica o principio activo), por sinónimo o por principio activo. */
export function resolveDrugClasses(value: string | null | undefined): DrugClass[] {
  const text = normalizeDrugText(value)
  if (!text) return []
  return DRUG_CLASSES.filter(
    drugClass =>
      drugClass.synonyms.some(synonym => containsPhrase(text, synonym)) || drugClass.ingredients.some(ingredient => containsPhrase(text, ingredient))
  )
}

/** La familia y todas sus superiores (la propia primero). */
function lineage(drugClass: DrugClass): DrugClass[] {
  const chain: DrugClass[] = []
  let current: DrugClass | undefined = drugClass
  while (current && !chain.includes(current)) {
    chain.push(current)
    current = current.parent ? BY_CODE.get(current.parent) : undefined
  }
  return chain
}

/**
 * Reactividad cruzada entre una alergia y un medicamento.
 * - `drug_class`: el medicamento pertenece a la familia alérgica o a una subfamilia (alergia a betalactámicos ↔ amoxicilina).
 * - `related_class`: familias hermanas bajo un mismo ancestro (alergia a penicilina ↔ cefalosporina).
 * Devuelve la coincidencia más fuerte o null.
 */
export function findDrugClassMatch(allergySubstance: string, medicationText: string): DrugClassMatch | null {
  const allergyClasses = resolveDrugClasses(allergySubstance)
  if (allergyClasses.length === 0) return null
  const medicationClasses = resolveDrugClasses(medicationText)
  let related: DrugClassMatch | null = null
  for (const medicationClass of medicationClasses) {
    const medicationLineage = lineage(medicationClass)
    for (const allergyClass of allergyClasses) {
      if (medicationLineage.includes(allergyClass)) return { matchType: 'drug_class', allergyClass, medicationClass }
      if (!related) {
        const allergyLineage = lineage(allergyClass)
        // Ancestro común que no sea la propia familia: hermanas dentro de un grupo (p. ej. betalactámicos).
        if (allergyLineage.slice(1).some(ancestor => medicationLineage.includes(ancestor))) {
          related = { matchType: 'related_class', allergyClass, medicationClass }
        }
      }
    }
  }
  return related
}
