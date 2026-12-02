import { SeedContext } from '../lib/seed-context'
import { LabAnalyteRef, SeedState } from '../lib/state'
import { CURRENT_YEAR, at } from '../lib/time'

export const SPECIALTIES = [
  { code: 'MG', name: 'Medicina general', description: 'Atención primaria y consulta externa general' },
  { code: 'MI', name: 'Medicina interna', description: 'Diagnóstico y manejo integral del adulto con enfermedad crónica o compleja' },
  { code: 'CG', name: 'Cirugía general', description: 'Procedimientos quirúrgicos abdominales, de pared y de tejidos blandos' },
  { code: 'PED', name: 'Pediatría', description: 'Atención del niño y el adolescente' },
  { code: 'GO', name: 'Ginecología y obstetricia', description: 'Salud de la mujer, control prenatal y atención del parto' },
  { code: 'CARD', name: 'Cardiología', description: 'Enfermedades del corazón y del sistema circulatorio' },
  { code: 'NEUMO', name: 'Neumología', description: 'Enfermedades respiratorias y de la vía aérea' },
  { code: 'ENDO', name: 'Endocrinología', description: 'Diabetes, tiroides y trastornos hormonales' },
  { code: 'ORTO', name: 'Ortopedia y traumatología', description: 'Lesiones y enfermedades del sistema musculoesquelético', status: 'inactive' }
]

/** Especialidades, perfiles del directorio médico y agendas semanales (weekday = EXTRACT(DOW)). */
export async function seedDirectory(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  for (const specialty of SPECIALTIES) {
    const { row } = await ctx.ensure('specialties', { tenant_id: tenantId, code: specialty.code }, () => ({
      id: ctx.uid(`specialty:${specialty.code}`),
      name: specialty.name,
      description: specialty.description,
      status: specialty.status ?? 'active'
    }))
    state.specialties[specialty.code] = row.id
  }

  const profiles = [
    { key: 'physician1', name: 'Dr. Juan Pablo Moreno Castillo', title: 'Médico general', license: 'RM-25-77123', years: 6, specialties: ['MG'], bio: 'Médico general con énfasis en riesgo cardiovascular y programas de crónicos.', online: true },
    { key: 'physician2', name: 'Dra. Catalina Rincón Ávila', title: 'Especialista en medicina interna', license: 'RM-11-45890', years: 12, specialties: ['MI'], bio: 'Internista dedicada a hospitalización y manejo de EPOC, diabetes e hipertensión.', online: true },
    { key: 'physician3', name: 'Dr. Mauricio Salazar Quintero', title: 'Especialista en cirugía general', license: 'RM-05-33671', years: 15, specialties: ['CG'], bio: 'Cirujano general; procedimientos ambulatorios y trauma.', online: false },
    { key: 'director', name: 'Dr. Ricardo Alberto Vélez Ospina', title: 'Director médico — internista', license: 'RM-11-2034', years: 28, specialties: ['MI'], bio: 'Director médico de la clínica.', online: false }
  ]
  for (const profile of profiles) {
    const { row } = await ctx.ensure('provider_profiles', { tenant_id: tenantId, user_id: state.users[profile.key] }, () => ({
      id: ctx.uid(`provider_profile:${profile.key}`),
      display_name: profile.name,
      professional_title: profile.title,
      license_number: profile.license,
      bio: profile.bio,
      years_of_experience: profile.years,
      languages: 'Español, Inglés',
      accepts_online_booking: profile.online,
      status: 'active'
    }))
    state.providerProfiles[profile.key] = row.id
    for (const code of profile.specialties) {
      await ctx.ensure('provider_specialties', { provider_profile_id: row.id, specialty_id: state.specialties[code] })
    }
  }

  const schedules = [
    ...[1, 2, 3, 4, 5].map(weekday => ({ key: 'physician1', facility: 'PRINCIPAL' as const, weekday, start: '07:00', end: '12:00', slot: 20, status: 'active' })),
    ...[2, 4].map(weekday => ({ key: 'physician2', facility: 'PRINCIPAL' as const, weekday, start: '14:00', end: '18:00', slot: 30, status: 'active' })),
    ...[1, 3].map(weekday => ({ key: 'physician2', facility: 'NORTE' as const, weekday, start: '08:00', end: '12:00', slot: 30, status: 'active' })),
    { key: 'physician3', facility: 'PRINCIPAL' as const, weekday: 5, start: '08:00', end: '12:00', slot: 30, status: 'active' },
    { key: 'physician3', facility: 'PRINCIPAL' as const, weekday: 3, start: '14:00', end: '17:00', slot: 30, status: 'inactive' }
  ]
  for (const schedule of schedules) {
    await ctx.ensure(
      'provider_schedules',
      { tenant_id: tenantId, facility_id: state.facilities[schedule.facility], provider_user_id: state.users[schedule.key], weekday: schedule.weekday, start_time: schedule.start },
      () => ({
        id: ctx.uid(`schedule:${schedule.key}:${schedule.facility}:${schedule.weekday}:${schedule.start}`),
        end_time: schedule.end,
        slot_minutes: schedule.slot,
        status: schedule.status
      })
    )
  }
}

export const TARIFFS = {
  CONSULTA_MG: { code: '890201', description: 'Consulta de primera vez por medicina general', type: 'consulta', price: 52000 },
  CONTROL_MG: { code: '890301', description: 'Consulta de control o seguimiento por medicina general', type: 'consulta', price: 45000 },
  CONSULTA_MI: { code: '890266', description: 'Consulta de primera vez por especialista en medicina interna', type: 'consulta', price: 85000 },
  URGENCIAS: { code: '890701', description: 'Consulta de urgencias por medicina general', type: 'consulta', price: 78000 },
  HEMOGRAMA: { code: '902210', description: 'Hemograma IV (hemoglobina, hematocrito, recuento de eritrocitos, leucocitos y plaquetas)', type: 'procedimiento', price: 18500 },
  GLUCOSA: { code: '903841', description: 'Glucosa en suero u otro fluido diferente a orina', type: 'procedimiento', price: 9800 },
  CREATININA: { code: '903895', description: 'Creatinina en suero u otros fluidos', type: 'procedimiento', price: 11200 },
  RX_TORAX: { code: '871121', description: 'Radiografía de tórax (PA o AP y lateral)', type: 'procedimiento', price: 68000, auth: true },
  REDUCCION: { code: '793201', description: 'Reducción cerrada de fractura de radio distal sin fijación interna', type: 'procedimiento', price: 640000, auth: true },
  ESTANCIA: { code: 'S12101', description: 'Internación general adultos — habitación bipersonal (día)', type: 'estancia', price: 285000, system: 'interno' },
  YESO: { code: 'INS-0451', description: 'Férula de yeso antebraquial', type: 'insumo', price: 45000, system: 'interno' }
} as const

/** Pagadores (EPS/aseguradoras), convenios por modalidad y tarifas negociadas. */
export async function seedPayers(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  const payers = [
    { code: 'EPS-BA', nit: '900456789', dv: '1', name: 'EPS Bienestar Andino S.A.', type: 'eps_contributivo', regime: 'contributivo', habilitation: 'EPS-091', term: 60, email: 'radicacion@bienestarandino.test', status: 'active' },
    { code: 'EPS-CS', nit: '901234567', dv: '3', name: 'EPS Comunitaria del Sur', type: 'eps_subsidiado', regime: 'subsidiado', habilitation: 'EPSS-41', term: 90, email: 'cuentasmedicas@comunitariasur.test', status: 'active' },
    { code: 'PREP-VP', nit: '860987654', dv: '2', name: 'Vida Plena Medicina Prepagada S.A.', type: 'medicina_prepagada', regime: 'no_aplica', habilitation: 'MP-017', term: 30, email: 'facturas@vidaplena.test', status: 'active' },
    { code: 'SOAT-AA', nit: '860123456', dv: '7', name: 'Aseguradora Andina — Ramo SOAT', type: 'soat', regime: 'no_aplica', habilitation: null, term: 30, email: 'soat@aseguradoraandina.test', status: 'active' },
    { code: 'ARL-PS', nit: '830765432', dv: '5', name: 'ARL Protección Segura', type: 'arl', regime: 'no_aplica', habilitation: null, term: 45, email: 'reclamaciones@arlproteccion.test', status: 'inactive' }
  ]
  for (const payer of payers) {
    const { row } = await ctx.ensure('payers', { tenant_id: tenantId, code: payer.code }, () => ({
      id: ctx.uid(`payer:${payer.code}`),
      nit: payer.nit,
      verification_digit: payer.dv,
      name: payer.name,
      type: payer.type,
      status: payer.status,
      regime: payer.regime,
      habilitation_code: payer.habilitation,
      address: 'Avenida Calle 26 # 69-76',
      city: 'Bogotá D.C.',
      phone: '6015550000',
      filing_email: payer.email,
      payment_term_days: payer.term,
      notes: payer.status === 'inactive' ? 'Sin contrato vigente desde el cierre del convenio anterior.' : null
    }))
    state.payers[payer.code] = row.id
  }

  const year = Number(CURRENT_YEAR)
  const agreements = [
    {
      code: `CONV-BA-${year}`, payer: 'EPS-BA', name: `Convenio evento contributivo ${year}`, modality: 'evento', regime: 'contributivo', from: `${year}-01-01`, to: `${year}-12-31`,
      manual: 'soat', adjustment: -5, term: 60, prior: true, status: 'vigente', ceiling: 1200000000,
      tariffs: ['CONSULTA_MG', 'CONTROL_MG', 'CONSULTA_MI', 'URGENCIAS', 'HEMOGRAMA', 'GLUCOSA', 'CREATININA', 'RX_TORAX', 'ESTANCIA'], facilities: ['PRINCIPAL', 'NORTE']
    },
    {
      code: `CONV-CS-${year}`, payer: 'EPS-CS', name: `Convenio evento subsidiado ${year}`, modality: 'evento', regime: 'subsidiado', from: `${year}-02-01`, to: `${year + 1}-01-31`,
      manual: 'iss_2001', adjustment: 30, term: 90, prior: true, status: 'vigente', ceiling: 650000000,
      tariffs: ['CONSULTA_MG', 'CONSULTA_MI', 'URGENCIAS', 'HEMOGRAMA', 'RX_TORAX', 'ESTANCIA', 'GLUCOSA'], facilities: ['PRINCIPAL']
    },
    {
      code: `CONV-VP-${year}`, payer: 'PREP-VP', name: `Convenio prepagada plan Oro ${year}`, modality: 'evento', regime: 'otro', from: `${year}-01-01`, to: `${year}-12-31`,
      manual: 'propio', adjustment: 0, term: 30, prior: false, status: 'vigente', ceiling: null,
      tariffs: ['CONSULTA_MG', 'CONTROL_MG', 'CONSULTA_MI', 'GLUCOSA', 'HEMOGRAMA'], facilities: ['PRINCIPAL', 'NORTE']
    },
    {
      code: `CONV-CS-CAP-${year + 1}`, payer: 'EPS-CS', name: `Cápita primer nivel ${year + 1} (en negociación)`, modality: 'capitacion', regime: 'subsidiado', from: `${year + 1}-02-01`, to: `${year + 2}-01-31`,
      manual: 'iss_2001', adjustment: 25, term: 90, prior: false, status: 'borrador', ceiling: null, population: 1500, capitation: 18500,
      tariffs: [], facilities: ['NORTE']
    },
    {
      code: `CONV-BA-${year - 1}`, payer: 'EPS-BA', name: `Convenio evento contributivo ${year - 1}`, modality: 'evento', regime: 'contributivo', from: `${year - 1}-01-01`, to: `${year - 1}-12-31`,
      manual: 'soat', adjustment: -8, term: 60, prior: true, status: 'terminado', ceiling: 1000000000, statusReason: 'Vencimiento del plazo contractual; reemplazado por el convenio del año en curso',
      tariffs: ['CONSULTA_MG', 'URGENCIAS'], facilities: ['PRINCIPAL']
    }
  ]

  for (const agreement of agreements) {
    const { row } = await ctx.ensure('agreements', { tenant_id: tenantId, code: agreement.code }, () => ({
      id: ctx.uid(`agreement:${agreement.code}`),
      name: agreement.name,
      payer_id: state.payers[agreement.payer],
      modality: agreement.modality,
      regime: agreement.regime,
      valid_from: agreement.from,
      valid_to: agreement.to,
      base_manual: agreement.manual,
      manual_adjustment_percent: agreement.adjustment,
      ceiling_value: agreement.ceiling,
      assigned_population: (agreement as { population?: number }).population ?? null,
      capitation_value: (agreement as { capitation?: number }).capitation ?? null,
      payment_term_days: agreement.term,
      requires_prior_authorization: agreement.prior,
      status: agreement.status,
      // Sin adjuntos físicos: el soporte se referencia como texto.
      support_document: agreement.status === 'borrador' ? null : `Contrato ${agreement.code} — expediente físico en el archivo de contratación`,
      notes: null,
      status_reason: (agreement as { statusReason?: string }).statusReason ?? null,
      status_changed_at: agreement.status === 'borrador' ? null : at(-300, '10:00'),
      created_by: state.users.contracts,
      updated_by: agreement.status === 'borrador' ? null : state.users.contracts
    }))
    state.agreements[agreement.code] = row.id
    for (const facility of agreement.facilities) {
      await ctx.ensure('agreement_facilities', { agreement_id: row.id, facility_id: state.facilities[facility as 'PRINCIPAL' | 'NORTE'] })
    }
    for (const key of agreement.tariffs) {
      const tariff = TARIFFS[key as keyof typeof TARIFFS] as { code: string; description: string; type: string; price: number; auth?: boolean; system?: string }
      const factor = 1 + agreement.adjustment / 100
      await ctx.ensure('agreement_tariffs', { agreement_id: row.id, service_code: tariff.code }, () => ({
        id: ctx.uid(`tariff:${agreement.code}:${tariff.code}`),
        tenant_id: tenantId,
        code_system: tariff.system ?? 'cups',
        description: tariff.description,
        service_type: tariff.type,
        // Exactamente uno de valor pactado o porcentaje sobre el manual tarifario.
        agreed_value: agreement.manual === 'propio' || tariff.type === 'estancia' ? Math.round(tariff.price * factor) : null,
        manual_percent: agreement.manual === 'propio' || tariff.type === 'estancia' ? null : 100 + agreement.adjustment,
        requires_authorization: Boolean(tariff.auth),
        max_quantity: tariff.type === 'estancia' ? 30 : null
      }))
    }
  }
}

export const MEDICATIONS = [
  { code: 'ACET500', name: 'Acetaminofén 500 mg tableta', ingredient: 'Acetaminofén', concentration: '500 mg', unit: 'tableta', doseUnit: 'mg', max: 4000 },
  { code: 'ACETJBE', name: 'Acetaminofén 150 mg/5 mL jarabe', ingredient: 'Acetaminofén', concentration: '150 mg/5 mL', unit: 'frasco 90 mL', doseUnit: 'mg', max: 2400 },
  { code: 'IBU400', name: 'Ibuprofeno 400 mg tableta', ingredient: 'Ibuprofeno', concentration: '400 mg', unit: 'tableta', doseUnit: 'mg', max: 2400 },
  { code: 'AMOX500', name: 'Amoxicilina 500 mg cápsula', ingredient: 'Amoxicilina', concentration: '500 mg', unit: 'cápsula', doseUnit: 'mg', max: 3000 },
  { code: 'LOS50', name: 'Losartán potásico 50 mg tableta', ingredient: 'Losartán', concentration: '50 mg', unit: 'tableta', doseUnit: 'mg', max: 100 },
  { code: 'MET850', name: 'Metformina 850 mg tableta', ingredient: 'Metformina', concentration: '850 mg', unit: 'tableta', doseUnit: 'mg', max: 2550 },
  { code: 'OME20', name: 'Omeprazol 20 mg cápsula', ingredient: 'Omeprazol', concentration: '20 mg', unit: 'cápsula', doseUnit: 'mg', max: 40 },
  { code: 'SALB100', name: 'Salbutamol 100 mcg/dosis inhalador', ingredient: 'Salbutamol', concentration: '100 mcg/dosis', unit: 'inhalador 200 dosis', doseUnit: 'mcg', max: 800 },
  { code: 'CEFTRX1G', name: 'Ceftriaxona 1 g polvo para solución inyectable', ingredient: 'Ceftriaxona', concentration: '1 g', unit: 'vial', doseUnit: 'g', max: 4 },
  { code: 'ENOX40', name: 'Enoxaparina 40 mg/0,4 mL solución inyectable', ingredient: 'Enoxaparina', concentration: '40 mg/0,4 mL', unit: 'jeringa prellenada', doseUnit: 'mg', max: 80 },
  { code: 'RANI150', name: 'Ranitidina 150 mg tableta', ingredient: 'Ranitidina', concentration: '150 mg', unit: 'tableta', doseUnit: null, max: null, status: 'inactive' }
]

export async function seedMedications(ctx: SeedContext, state: SeedState): Promise<void> {
  for (const medication of MEDICATIONS) {
    const { row } = await ctx.ensure('medications', { tenant_id: state.tenantId, code: medication.code }, () => ({
      id: ctx.uid(`medication:${medication.code}`),
      name: medication.name,
      active_ingredient: medication.ingredient,
      concentration: medication.concentration,
      unit_of_measure: medication.unit,
      status: medication.status ?? 'active',
      dose_unit: medication.doseUnit,
      max_daily_dose: medication.max
    }))
    state.medications[medication.code] = {
      id: row.id,
      code: medication.code,
      name: row.name,
      activeIngredient: row.active_ingredient,
      doseUnit: row.dose_unit,
      maxDailyDose: row.max_daily_dose === null ? null : Number(row.max_daily_dose)
    }
  }
}

type RangeSeed = Partial<LabAnalyteRef['ranges'][number]>

const LAB_TESTS: Array<{
  code: string
  name: string
  section: string
  specimen: string
  container: string
  volume: number | null
  fasting: boolean
  tat: number
  analytes: Array<{ code: string; name: string; unit: string | null; ranges: RangeSeed[] }>
}> = [
  {
    code: '902210', name: 'Hemograma IV', section: 'hematologia', specimen: 'sangre_total', container: 'Tubo tapa lila (EDTA K2)', volume: 3, fasting: false, tat: 4,
    analytes: [
      { code: 'HGB', name: 'Hemoglobina', unit: 'g/dL', ranges: [{ minValue: 12, maxValue: 17.5, criticalLow: 7, criticalHigh: 20 }, { sex: 'F', minValue: 12, maxValue: 16 }, { sex: 'M', minValue: 13.5, maxValue: 17.5 }] },
      { code: 'HCT', name: 'Hematocrito', unit: '%', ranges: [{ minValue: 36, maxValue: 52, criticalLow: 20, criticalHigh: 60 }] },
      { code: 'WBC', name: 'Recuento de leucocitos', unit: '10³/µL', ranges: [{ minValue: 4.5, maxValue: 11, criticalLow: 2, criticalHigh: 30 }] },
      { code: 'PLT', name: 'Recuento de plaquetas', unit: '10³/µL', ranges: [{ minValue: 150, maxValue: 450, criticalLow: 20, criticalHigh: 1000 }] }
    ]
  },
  {
    code: '903841', name: 'Glucosa en suero', section: 'quimica', specimen: 'suero', container: 'Tubo tapa roja (sin aditivo)', volume: 2, fasting: true, tat: 2,
    analytes: [{ code: 'GLU', name: 'Glucosa basal', unit: 'mg/dL', ranges: [{ minValue: 70, maxValue: 100, criticalLow: 40, criticalHigh: 500 }] }]
  },
  {
    code: '903895', name: 'Creatinina en suero', section: 'quimica', specimen: 'suero', container: 'Tubo tapa roja (sin aditivo)', volume: 2, fasting: false, tat: 2,
    analytes: [{ code: 'CREA', name: 'Creatinina', unit: 'mg/dL', ranges: [{ minValue: 0.6, maxValue: 1.2, criticalHigh: 10 }, { ageMinYears: 65, minValue: 0.7, maxValue: 1.4, criticalHigh: 10 }] }]
  },
  {
    code: '907106', name: 'Uroanálisis', section: 'uroanalisis', specimen: 'orina', container: 'Frasco estéril de boca ancha', volume: 20, fasting: false, tat: 3,
    analytes: [
      { code: 'DENS', name: 'Densidad urinaria', unit: null, ranges: [{ minValue: 1.005, maxValue: 1.03 }] },
      { code: 'PHU', name: 'pH urinario', unit: null, ranges: [{ minValue: 5, maxValue: 8 }] }
    ]
  },
  {
    code: '903818', name: 'Colesterol total', section: 'quimica', specimen: 'suero', container: 'Tubo tapa roja (sin aditivo)', volume: 2, fasting: true, tat: 4,
    analytes: [{ code: 'CHOL', name: 'Colesterol total', unit: 'mg/dL', ranges: [{ maxValue: 200 }] }]
  }
]

/** Catálogo de laboratorio: pruebas, analitos y rangos de referencia por sexo/edad. */
export async function seedLabCatalog(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  for (const test of LAB_TESTS) {
    const { row } = await ctx.ensure('lab_tests', { tenant_id: tenantId, code: test.code }, () => ({
      id: ctx.uid(`lab_test:${test.code}`),
      name: test.name,
      section: test.section,
      specimen_type: test.specimen,
      container: test.container,
      volume_ml: test.volume,
      fasting_required: test.fasting,
      tat_hours: test.tat,
      is_active: true
    }))
    const analytes: LabAnalyteRef[] = []
    for (const [index, analyte] of test.analytes.entries()) {
      const created = await ctx.ensure('lab_analytes', { test_id: row.id, code: analyte.code }, () => ({
        id: ctx.uid(`lab_analyte:${test.code}:${analyte.code}`),
        tenant_id: tenantId,
        name: analyte.name,
        unit: analyte.unit,
        sort_order: index + 1,
        is_active: true
      }))
      const ranges = analyte.ranges.map(range => ({
        sex: range.sex ?? null,
        ageMinYears: range.ageMinYears ?? null,
        ageMaxYears: range.ageMaxYears ?? null,
        minValue: range.minValue ?? null,
        maxValue: range.maxValue ?? null,
        criticalLow: range.criticalLow ?? null,
        criticalHigh: range.criticalHigh ?? null
      }))
      for (const [rangeIndex, range] of ranges.entries()) {
        await ctx.ensureById('lab_reference_ranges', `${test.code}:${analyte.code}:${rangeIndex}`, () => ({
          analyte_id: created.row.id,
          sex: range.sex,
          age_min_years: range.ageMinYears,
          age_max_years: range.ageMaxYears,
          min_value: range.minValue,
          max_value: range.maxValue,
          critical_low: range.criticalLow,
          critical_high: range.criticalHigh
        }))
      }
      analytes.push({ id: created.row.id, code: analyte.code, name: analyte.name, unit: analyte.unit, ranges })
    }
    state.labTests[test.code] = { id: row.id, name: test.name, specimenType: test.specimen, container: test.container, analytes }
  }
}

/** Canales de contacto institucionales (portal y sitio público). */
export async function seedContactChannels(ctx: SeedContext, state: SeedState): Promise<void> {
  const channels = [
    { key: 'general', facility: null, type: 'general', label: 'Conmutador general', phone: '6017451000', email: 'contacto@sanrafael.test', address: 'Calle 63 # 11-20, Bogotá', availability: 'Lunes a domingo, 24 horas', order: 1 },
    { key: 'appointments', facility: null, type: 'appointments', label: 'Línea de citas', phone: '6017451010', email: 'citas@sanrafael.test', availability: 'Lunes a viernes 7:00–19:00; sábados 8:00–13:00', order: 2 },
    { key: 'whatsapp', facility: null, type: 'whatsapp', label: 'WhatsApp de citas', phone: '3017451010', availability: 'Lunes a viernes 7:00–19:00', order: 3 },
    { key: 'billing', facility: null, type: 'billing', label: 'Facturación y cartera', phone: '6017451030', email: 'facturacion@sanrafael.test', availability: 'Lunes a viernes 8:00–17:00', order: 4 },
    { key: 'pqrs', facility: null, type: 'pqrs', label: 'Atención al usuario (SIAU)', phone: '6017451040', email: 'siau@sanrafael.test', availability: 'Lunes a viernes 7:00–17:00', order: 5 },
    { key: 'email', facility: null, type: 'email', label: 'Correo institucional', email: 'info@sanrafael.test', availability: 'Respuesta en 2 días hábiles', order: 6 },
    { key: 'p-emergency', facility: 'PRINCIPAL', type: 'emergency', label: 'Urgencias Sede Principal', phone: '6017451111', address: 'Calle 63 # 11-20, Bogotá', availability: '24 horas', emergency: true, order: 1 },
    { key: 'p-ambulance', facility: 'PRINCIPAL', type: 'ambulance', label: 'Central de ambulancias', phone: '6017451122', availability: '24 horas', emergency: true, order: 2 },
    { key: 'p-pharmacy', facility: 'PRINCIPAL', type: 'pharmacy', label: 'Farmacia Sede Principal', phone: '6017451050', availability: 'Lunes a sábado 7:00–21:00', order: 3 },
    { key: 'p-laboratory', facility: 'PRINCIPAL', type: 'laboratory', label: 'Laboratorio clínico', phone: '6017451060', email: 'laboratorio@sanrafael.test', availability: 'Toma de muestras 6:00–10:00', order: 4 },
    { key: 'n-emergency', facility: 'NORTE', type: 'emergency', label: 'Urgencias Sede Norte', phone: '6017452111', address: 'Carrera 7 # 134-50, Bogotá', availability: '24 horas', emergency: true, order: 1 },
    { key: 'n-general', facility: 'NORTE', type: 'general', label: 'Recepción Sede Norte', phone: '6017452000', availability: 'Lunes a viernes 7:00–18:00', order: 2 },
    { key: 'old-fax', facility: null, type: 'general', label: 'Fax administrativo (fuera de servicio)', phone: '6017451099', availability: null, order: 99, status: 'inactive' }
  ]
  for (const channel of channels) {
    await ctx.ensureById('contact_channels', channel.key, () => ({
      tenant_id: state.tenantId,
      facility_id: channel.facility ? state.facilities[channel.facility as 'PRINCIPAL' | 'NORTE'] : null,
      type: channel.type,
      label: channel.label,
      phone: channel.phone ?? null,
      email: channel.email ?? null,
      address: channel.address ?? null,
      availability: channel.availability,
      is_emergency: channel.emergency ?? false,
      display_order: channel.order,
      status: channel.status ?? 'active'
    }))
  }
}
