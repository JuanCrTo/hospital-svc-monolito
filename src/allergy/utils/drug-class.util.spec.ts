import { DRUG_CLASSES } from '../constants/drug-classes.constants'
import { findDrugClassMatch, normalizeDrugText, resolveDrugClasses } from './drug-class.util'

const match = (allergy: string, medication: string) => findDrugClassMatch(allergy, medication)?.matchType ?? null

describe('drug-class cross-reactivity', () => {
  it.each([
    ['Penicilina', 'Amoxicilina 500 mg'],
    ['penicilinas', 'Ampicilina + Sulbactam'],
    ['Alergia a la PENICILINA', 'Amoxicilina/Ácido clavulánico'],
    ['amoxicilina', 'Dicloxacilina'],
    ['Betalactámicos', 'Cefalexina'],
    ['Betalactámicos', 'Meropenem'],
    ['Sulfas', 'Trimetoprim Sulfametoxazol'],
    ['AINEs', 'Ibuprofeno 400 mg'],
    ['AINES', 'Celecoxib'],
    ['Ibuprofeno', 'Naproxeno'],
    ['Opioides', 'Tramadol clorhidrato'],
    ['Codeína', 'Morfina'],
    ['Carbamazepina', 'Fenitoína'],
    ['Contraste yodado', 'Iohexol']
  ])('same family: %s ↔ %s → drug_class', (allergy, medication) => {
    expect(match(allergy, medication)).toBe('drug_class')
  })

  it.each([
    ['Penicilina', 'Ceftriaxona 1 g'],
    ['Amoxicilina', 'Cefalexina'],
    ['Penicilina', 'Imipenem'],
    ['Ibuprofeno', 'Celecoxib'],
    ['Ibuprofeno', 'Metamizol (dipirona)']
  ])('related family: %s ↔ %s → related_class', (allergy, medication) => {
    expect(match(allergy, medication)).toBe('related_class')
  })

  it.each([
    ['Penicilina', 'Azitromicina'],
    ['Sulfas', 'Ciprofloxacina'],
    ['Lidocaína', 'Benzocaína'],
    ['Huevo', 'Amoxicilina'],
    ['Látex', 'Ibuprofeno'],
    ['Opioides', 'Acetaminofén']
  ])('unrelated: %s ↔ %s → no conflict', (allergy, medication) => {
    expect(match(allergy, medication)).toBeNull()
  })

  it('matches whole words only (no partial-token false positives)', () => {
    expect(resolveDrugClasses('ceftri')).toEqual([])
    expect(resolveDrugClasses('morfina').map(c => c.code)).toEqual(['opioides'])
  })

  it('normalizes accents, case and separators', () => {
    expect(normalizeDrugText('  Ácido  Acetilsalicílico/CAFEÍNA ')).toBe('acido acetilsalicilico cafeina')
  })

  it('catalog is consistent: unique codes, existing parents, normalized entries', () => {
    const codes = DRUG_CLASSES.map(c => c.code)
    expect(new Set(codes).size).toBe(codes.length)
    for (const drugClass of DRUG_CLASSES) {
      if (drugClass.parent) expect(codes).toContain(drugClass.parent)
      for (const term of [...drugClass.synonyms, ...drugClass.ingredients]) expect(normalizeDrugText(term)).toBe(term)
    }
  })
})
