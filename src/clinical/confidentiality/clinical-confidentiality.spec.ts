import {
  defaultNoteConfidentiality,
  isPortalVisibleDocument,
  loadSensitiveEncounterIds,
  PORTAL_GENERIC_ENCOUNTER_REASON,
  portalEncounterReason,
  sensitiveEncounterIdsFrom
} from './clinical-confidentiality'

describe('clinical-confidentiality (canales del portal)', () => {
  const OLD_ENV = process.env.CLINICAL_CONFIDENTIAL_ICD10_PREFIXES
  beforeEach(() => delete process.env.CLINICAL_CONFIDENTIAL_ICD10_PREFIXES)
  afterAll(() => {
    if (OLD_ENV === undefined) delete process.env.CLINICAL_CONFIDENTIAL_ICD10_PREFIXES
    else process.env.CLINICAL_CONFIDENTIAL_ICD10_PREFIXES = OLD_ENV
  })

  it('una atención es confidencial por marca explícita o por la regla en legados', () => {
    const set = sensitiveEncounterIdsFrom([
      { encounterId: 'a', code: 'J06.9', confidential: true },
      { encounterId: 'b', code: 'F32.1', confidential: null },
      { encounterId: 'c', code: 'F32.1', confidential: false },
      { encounterId: 'd', code: 'J06.9', confidential: null }
    ])
    expect([...set].sort()).toEqual(['a', 'b'])
  })

  it('el motivo de una atención confidencial se reemplaza por uno genérico', () => {
    const sensitive = new Set(['a'])
    expect(portalEncounterReason({ id: 'a', reason: 'Consulta psiquiatría' }, sensitive)).toBe(PORTAL_GENERIC_ENCOUNTER_REASON)
    expect(portalEncounterReason({ id: 'b', reason: 'Control' }, sensitive)).toBe('Control')
    expect(portalEncounterReason({ id: 'b', reason: null }, sensitive)).toBeNull()
  })

  it('las notas nuevas se marcan si la atención tiene un diagnóstico confidencial', () => {
    expect(defaultNoteConfidentiality([])).toBe(false)
    expect(defaultNoteConfidentiality([{ code: 'J06.9', confidential: false }])).toBe(false)
    expect(defaultNoteConfidentiality([{ code: 'J06.9', confidential: true }])).toBe(true)
    expect(defaultNoteConfidentiality([{ code: 'B20', confidential: null }])).toBe(true)
    expect(defaultNoteConfidentiality([{ code: 'F20', confidential: false }])).toBe(false)
  })

  it('documentos: oculta los del hospital en atenciones confidenciales, nunca los del paciente', () => {
    const sensitive = new Set(['a'])
    expect(isPortalVisibleDocument({ encounterId: 'a', source: 'staff' }, sensitive)).toBe(false)
    expect(isPortalVisibleDocument({ encounterId: 'a', source: 'patient' }, sensitive)).toBe(true)
    expect(isPortalVisibleDocument({ encounterId: 'b', source: 'staff' }, sensitive)).toBe(true)
    expect(isPortalVisibleDocument({ encounterId: null, source: 'staff' }, sensitive)).toBe(true)
  })

  it('loadSensitiveEncounterIds consulta diagnósticos vigentes del paciente y aplica la regla', async () => {
    const query = jest.fn().mockResolvedValue([
      { encounterId: 'a', code: 'F41.1', confidential: null },
      { encounterId: 'b', code: 'K35', confidential: null }
    ])
    const set = await loadSensitiveEncounterIds({ query }, 't1', 'p1')
    expect([...set]).toEqual(['a'])
    expect(query).toHaveBeenCalledWith(expect.stringContaining('amends_diagnosis_id'), ['t1', 'p1'])
  })

  it('respeta la configuración: cadena vacía desactiva la regla en legados', async () => {
    process.env.CLINICAL_CONFIDENTIAL_ICD10_PREFIXES = ''
    expect(sensitiveEncounterIdsFrom([{ encounterId: 'a', code: 'F41.1', confidential: null }]).size).toBe(0)
  })
})
