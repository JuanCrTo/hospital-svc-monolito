import { TRIAGE_TARGET_MINUTES } from 'src/emergency-care/constants/emergency.constants'
import { FacilityKey, PatientKey } from '../data/people'
import { Clinic } from '../lib/clinical-helpers'
import { SeedContext } from '../lib/seed-context'
import { SeedState } from '../lib/state'
import { CURRENT_YEAR, addMinutes, at, day, minutesBetween, on, scheduleDate } from '../lib/time'

const WEEKDAYS = [1, 2, 3, 4, 5]
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000)

/** Fechas de agenda alineadas con provider_schedules (DOW y franjas de cada profesional). */
const DATES = {
  e1: scheduleDate(WEEKDAYS, -1, 0, -20),
  e2: scheduleDate(WEEKDAYS, -1, 0, -15),
  e3: scheduleDate([2, 4], -1, 0, -30),
  e4: scheduleDate(WEEKDAYS, -1, 0, -10),
  e5: scheduleDate(WEEKDAYS, -1, 0, -5),
  today: scheduleDate(WEEKDAYS, -1, 0, 0),
  noShow: scheduleDate(WEEKDAYS, -1, 0, -40),
  p1Control: scheduleDate(WEEKDAYS, 1, 0, 7),
  p4Prenatal: scheduleDate(WEEKDAYS, 1, 0, 3),
  p3Norte: scheduleDate([1, 3], 1, 0, 5),
  p5Cancelled: scheduleDate(WEEKDAYS, 1, 0, 9)
}

export async function seedCare(ctx: SeedContext, state: SeedState): Promise<void> {
  const clinic = new Clinic(ctx, state)
  await seedAppointments(ctx, state)
  await seedEncounters(ctx, state, clinic)
  await seedHospitalization(ctx, state)
  await seedEmergency(ctx, state)
  await seedFollowUp(ctx, state)
  await seedCareNotifications(state, clinic)
}

async function seedAppointments(ctx: SeedContext, state: SeedState): Promise<void> {
  const list: Array<{
    key: string
    patient: PatientKey
    provider: string
    facility: FacilityKey
    date: string
    time: string
    minutes: number
    status: 'scheduled' | 'checked_in' | 'cancelled' | 'completed' | 'no_show'
    createdBy: string
    reason: string
    cancel?: string
  }> = [
    { key: 'A1', patient: 'p1', provider: 'physician1', facility: 'PRINCIPAL', date: DATES.e1, time: '07:00', minutes: 20, status: 'completed', createdBy: 'portal:p1', reason: 'Control de hipertensión y renovación de fórmula' },
    { key: 'A2', patient: 'p2', provider: 'physician1', facility: 'PRINCIPAL', date: DATES.e2, time: '07:20', minutes: 20, status: 'completed', createdBy: 'admissions', reason: 'Control de diabetes' },
    { key: 'A3', patient: 'p3', provider: 'physician2', facility: 'PRINCIPAL', date: DATES.e3, time: '14:00', minutes: 30, status: 'completed', createdBy: 'admissions', reason: 'Valoración por medicina interna — EPOC' },
    { key: 'A4', patient: 'p4', provider: 'physician1', facility: 'PRINCIPAL', date: DATES.e4, time: '07:40', minutes: 20, status: 'completed', createdBy: 'portal:p4', reason: 'Control prenatal' },
    { key: 'A5', patient: 'p5', provider: 'physician1', facility: 'PRINCIPAL', date: DATES.e5, time: '08:00', minutes: 20, status: 'completed', createdBy: 'admissions', reason: 'Fiebre y dolor de garganta' },
    { key: 'A6', patient: 'p2', provider: 'physician1', facility: 'PRINCIPAL', date: DATES.today, time: '09:00', minutes: 20, status: 'checked_in', createdBy: 'portal:p2', reason: 'Revisión de exámenes y epigastralgia' },
    { key: 'A7', patient: 'p1', provider: 'physician1', facility: 'PRINCIPAL', date: DATES.p1Control, time: '07:20', minutes: 20, status: 'scheduled', createdBy: 'portal:p1', reason: 'Control de presión arterial con resultados' },
    { key: 'A8', patient: 'p4', provider: 'physician1', facility: 'PRINCIPAL', date: DATES.p4Prenatal, time: '08:20', minutes: 20, status: 'scheduled', createdBy: 'admissions', reason: 'Control prenatal semana 21' },
    { key: 'A9', patient: 'p3', provider: 'physician2', facility: 'NORTE', date: DATES.p3Norte, time: '08:30', minutes: 30, status: 'scheduled', createdBy: 'portal:p3', reason: 'Seguimiento de EPOC' },
    { key: 'A10', patient: 'p5', provider: 'physician1', facility: 'PRINCIPAL', date: DATES.p5Cancelled, time: '09:00', minutes: 20, status: 'cancelled', createdBy: 'admissions', reason: 'Control pediátrico', cancel: 'La acudiente solicita reprogramar por viaje familiar' },
    { key: 'A11', patient: 'p2', provider: 'physician1', facility: 'PRINCIPAL', date: DATES.noShow, time: '10:00', minutes: 20, status: 'no_show', createdBy: 'admissions', reason: 'Control de diabetes' }
  ]
  for (const item of list) {
    const startsAt = on(item.date, item.time)
    const createdBy = item.createdBy.startsWith('portal:') ? state.patients[item.createdBy.slice(7) as PatientKey].userId : state.users[item.createdBy]
    const { row } = await ctx.ensureById('appointments', item.key, () => ({
      tenant_id: state.tenantId,
      facility_id: state.facilities[item.facility],
      patient_id: state.patients[item.patient].id,
      provider_user_id: state.users[item.provider],
      schedule_id: null,
      starts_at: startsAt,
      ends_at: addMinutes(startsAt, item.minutes),
      status: item.status,
      reason: item.reason,
      cancellation_reason: item.cancel ?? null,
      canceled_at: item.cancel ? at(-1, '16:20') : null,
      created_by: createdBy,
      created_at: addMinutes(startsAt, -6 * 24 * 60)
    }))
    state.appointments[item.key] = row.id
  }
}

async function seedEncounters(ctx: SeedContext, state: SeedState, clinic: Clinic): Promise<void> {
  // Orden cronológico: los consecutivos (REM, LAB) siguen las fechas de atención.
  // ── E3b · Jorge Ramírez: hospitalización previa por exacerbación de EPOC ─────
  const e3b = await clinic.encounter({ key: 'E3b', patient: 'p3', provider: 'physician2', facility: 'PRINCIPAL', openedAt: at(-62, '07:30'), reason: 'Exacerbación aguda de EPOC' })
  if (e3b.open) {
    await clinic.vitals('E3b', 'v1', 'nurse', at(-62, '07:35'), { temperature: 37.9, systolic: 142, diastolic: 88, heartRate: 108, respiratoryRate: 26, oxygenSaturation: 86, weight: 68 })
    await clinic.vitals('E3b', 'v2', 'nurse', at(-59, '08:00'), { temperature: 36.7, systolic: 128, diastolic: 80, heartRate: 88, respiratoryRate: 19, oxygenSaturation: 92 })
    await clinic.note('E3b', 'n1', 'physician2', 'admission', 'Ingreso: paciente con EPOC GOLD 2, 3 días de aumento de disnea, esputo purulento y fiebre. SatO2 86 % al aire ambiente. Se hospitaliza para oxígeno, broncodilatadores, antibiótico y tromboprofilaxis.', at(-62, '08:30'))
    await clinic.diagnosis('E3b', 'd1', 'physician2', 'J441', 'Enfermedad pulmonar obstructiva crónica con exacerbación aguda, no especificada', 'primary', at(-62, '08:31'))
    await clinic.prescription({
      key: 'RX-P3-HOSP', encounterKey: 'E3b', patient: 'p3', by: 'physician2', at: at(-62, '08:40'), instructions: 'Tratamiento intrahospitalario.',
      lines: [
        { med: 'CEFTRX1G', doseAmount: 1, route: 'intravenosa', frequencyHours: 24, durationDays: 5, quantity: 5, dosage: '1 g', frequency: 'Cada 24 horas', instructions: 'Diluir en 100 mL de SSN, pasar en 30 minutos' },
        { med: 'ENOX40', doseAmount: 40, route: 'subcutanea', frequencyHours: 24, durationDays: 4, quantity: 4, dosage: '40 mg', frequency: 'Cada 24 horas' }
      ],
      outcome: { status: 'dispensada', by: 'pharmacist', at: at(-62, '09:30'), facility: 'PRINCIPAL' }
    })
    await clinic.note('E3b', 'n2', 'physician2', 'discharge', 'Egreso: evolución favorable, SatO2 92 % al aire ambiente, afebril 48 h. Se da salida con salbutamol y control por consulta externa en 4 semanas.', at(-58, '11:00'))
    await clinic.close('E3b', 'physician2')
  }

  // ── E3 · Jorge Ramírez: consulta de medicina interna ─────────────────────────
  const e3 = await clinic.encounter({ key: 'E3', patient: 'p3', provider: 'physician2', facility: 'PRINCIPAL', appointmentKey: 'A3', openedAt: on(DATES.e3, '14:02'), reason: 'Control posterior a hospitalización por EPOC' })
  if (e3.open) {
    await clinic.vitals('E3', 'v1', 'nurse', on(DATES.e3, '13:55'), { temperature: 36.8, systolic: 135, diastolic: 85, heartRate: 92, respiratoryRate: 22, oxygenSaturation: 91, weight: 67, height: 168 })
    await clinic.note('E3', 'n1', 'physician2', 'evolution', 'Paciente con EPOC, persiste disnea mMRC 2. Sibilancias espiratorias difusas. Se solicita radiografía de tórax y se remite a neumología para rehabilitación pulmonar. Se cancela espirometría por exacerbación reciente.', on(DATES.e3, '14:20'))
    await clinic.diagnosis('E3', 'd1', 'physician2', 'J449', 'Enfermedad pulmonar obstructiva crónica, no especificada', 'primary', on(DATES.e3, '14:21'))
    await clinic.order({ key: 'IMG-P3-RXT', encounterKey: 'E3', patient: 'p3', by: 'physician2', type: 'imaging', code: '871121', name: 'Radiografía de tórax (PA y lateral)', notes: 'Descartar neumonía y evaluar hiperinsuflación', requestedAt: on(DATES.e3, '14:22'), status: 'completed', startedAt: on(day(2, DATES.e3), '10:00'), completedAt: on(day(2, DATES.e3), '12:30') })
    await clinic.imagingStudy({ key: 'IS-P3-RXT', orderKey: 'IMG-P3-RXT', studyType: 'Radiografía de tórax PA y lateral', modality: 'CR', bodySite: 'Tórax', findings: 'Hiperinsuflación pulmonar con aplanamiento de ambos hemidiafragmas y aumento del espacio retroesternal. No hay consolidaciones ni derrame pleural. Silueta cardiaca de tamaño normal.', impression: 'Cambios compatibles con enfermedad pulmonar obstructiva crónica. Sin signos de neumonía.', performedAt: on(day(2, DATES.e3), '10:05'), reportedAt: on(day(2, DATES.e3), '12:30') })
    await clinic.prescription({
      key: 'RX-P3-1', encounterKey: 'E3', patient: 'p3', by: 'physician2', at: on(DATES.e3, '14:24'), instructions: 'Usar con inhalocámara. Enjuagar la boca después de cada uso.',
      lines: [{ med: 'SALB100', doseAmount: 200, route: 'inhalada', frequencyHours: 6, durationDays: 30, quantity: 1, dosage: '2 inhalaciones (200 mcg)', frequency: 'Cada 6 horas' }],
      outcome: { status: 'dispensada', by: 'pharmacist', at: on(DATES.e3, '15:30'), facility: 'PRINCIPAL' }
    })
    await procedure(ctx, state, {
      key: 'PR-P3-ESPI', encounterKey: 'E3', patient: 'p3', facility: 'PRINCIPAL', requestedBy: 'physician2', cups: '893805', name: 'Espirometría o curva de flujo-volumen simple', type: 'diagnostico', priority: 'rutinaria',
      indication: 'Estadificación de EPOC', diagnosis: ['J449', 'Enfermedad pulmonar obstructiva crónica, no especificada'], requiresConsent: false, status: 'cancelado', requestedAt: on(DATES.e3, '14:25'),
      cancel: { at: on(DATES.e3, '14:40'), by: 'physician2', reason: 'Exacerbación reciente; se difiere hasta completar 6 semanas de estabilidad clínica' }
    })
    await referral(ctx, state, {
      key: 'REF-P3-NEUMO', encounterKey: 'E3', patient: 'p3', facility: 'PRINCIPAL', type: 'externa', priority: 'prioritaria', status: 'enviada', reason: 'EPOC con exacerbaciones frecuentes; candidato a rehabilitación pulmonar',
      summary: 'Varón de 74 años, exfumador (40 paquetes/año), EPOC GOLD 2 con hospitalización reciente por exacerbación.', diagnosis: ['J449', 'Enfermedad pulmonar obstructiva crónica, no especificada'], service: 'Neumología y rehabilitación pulmonar',
      external: { name: 'Hospital Regional del Norte (red de la EPS)', reps: '1100109876', city: 'Bogotá D.C.' },
      referredBy: 'physician2', createdAt: on(DATES.e3, '14:30'), sentAt: on(DATES.e3, '14:35')
    })
    await clinic.close('E3', 'physician2')
  }

  // ── E1 · Carlos Martínez: hipertensión ────────────────────────────────────────
  const e1 = await clinic.encounter({ key: 'E1', patient: 'p1', provider: 'physician1', facility: 'PRINCIPAL', appointmentKey: 'A1', openedAt: on(DATES.e1, '07:03'), reason: 'Control de hipertensión arterial y renovación de fórmula' })
  if (e1.open) {
    await clinic.vitals('E1', 'v1', 'nurse', on(DATES.e1, '06:55'), { temperature: 36.6, systolic: 148, diastolic: 94, heartRate: 82, respiratoryRate: 16, oxygenSaturation: 96, weight: 84.5, height: 172 })
    await clinic.note('E1', 'n1', 'physician1', 'evolution', 'S: Paciente de 58 años con HTA en manejo con losartán 50 mg/día; refiere adherencia irregular y cefalea occipital ocasional. Fuma 5 cigarrillos/día.\nO: PA 148/94, FC 82, IMC 28,6. Ruidos cardiacos rítmicos sin soplos, sin edemas.\nA: HTA no controlada; dislipidemia por antecedente; tabaquismo activo.\nP: Continuar losartán, glucosa y creatinina, ECG, consejería antitabaco, valoración por cardiología. Control en 3 semanas.', on(DATES.e1, '07:15'))
    await clinic.diagnosis('E1', 'd1', 'physician1', 'I10', 'Hipertensión esencial (primaria)', 'primary', on(DATES.e1, '07:16'))
    await clinic.diagnosis('E1', 'd2', 'physician1', 'E785', 'Hiperlipidemia, no especificada', 'secondary', on(DATES.e1, '07:16'))
    await clinic.diagnosis('E1', 'd3', 'physician1', 'Z720', 'Problemas relacionados con el uso del tabaco', 'secondary', on(DATES.e1, '07:16'))
    await clinic.prescription({
      key: 'RX-P1-1', encounterKey: 'E1', patient: 'p1', by: 'physician1', at: on(DATES.e1, '07:17'), instructions: 'Tomar en la mañana. Controlar la presión en casa y llevar registro.',
      lines: [{ med: 'LOS50', doseAmount: 50, route: 'oral', frequencyHours: 24, durationDays: 30, quantity: 30, dosage: '1 tableta (50 mg)', frequency: 'Cada 24 horas' }],
      outcome: { status: 'dispensada', by: 'pharmacist', at: on(DATES.e1, '08:10'), facility: 'PRINCIPAL' }
    })
    const collected = on(day(1, DATES.e1), '06:30')
    const received = addMinutes(collected, 25)
    for (const [orderKey, code, name, value] of [['L-P1-GLU', '903841', 'Glucosa en suero', '112'], ['L-P1-CREA', '903895', 'Creatinina en suero', '1.05']] as const) {
      await clinic.order({ key: orderKey, encounterKey: 'E1', patient: 'p1', by: 'physician1', type: 'lab', code, name, notes: 'Paciente hipertenso. Ayuno de 8 horas.', requestedAt: on(DATES.e1, '07:18'), status: 'completed', startedAt: collected, completedAt: addMinutes(received, 140) })
      await clinic.labSpecimen({ key: `S-${orderKey}`, orderKey, patient: 'p1', testCode: code, status: 'procesada', collectedBy: 'labTech', collectedAt: collected, receivedAt: received, values: { [code === '903841' ? 'GLU' : 'CREA']: value }, validate: true })
    }
    await procedure(ctx, state, {
      key: 'PR-P1-ECG', encounterKey: 'E1', patient: 'p1', facility: 'PRINCIPAL', requestedBy: 'physician1', cups: '895100', name: 'Electrocardiograma de ritmo o de superficie', type: 'diagnostico', priority: 'rutinaria',
      indication: 'Hipertensión no controlada; descartar hipertrofia ventricular izquierda', diagnosis: ['I10', 'Hipertensión esencial (primaria)'], requiresConsent: false, status: 'solicitado', requestedAt: on(DATES.e1, '07:19')
    })
    await referral(ctx, state, {
      key: 'REF-P1-CARD', encounterKey: 'E1', patient: 'p1', facility: 'PRINCIPAL', type: 'interna', priority: 'prioritaria', status: 'atendida', reason: 'HTA no controlada con riesgo cardiovascular alto',
      summary: 'Varón de 58 años, HTA desde 2015, tabaquismo activo, antecedente familiar de IAM. PA 148/94 pese a losartán.', diagnosis: ['I10', 'Hipertensión esencial (primaria)'], service: 'Consulta de cardiología', specialty: 'CARD',
      referredBy: 'physician1', createdAt: on(DATES.e1, '07:20'), sentAt: on(DATES.e1, '07:25'), acceptedAt: on(day(1, DATES.e1), '10:00'), decidedBy: 'director', attendedAt: on(day(6, DATES.e1), '15:00'),
      counter: { findings: 'ECG con criterios de voltaje para HVI. Ecocardiograma: FEVI 60 %, HVI concéntrica leve.', conduct: 'Se ajusta losartán a 100 mg/día y se adiciona amlodipino 5 mg.', recommendations: 'Control de PA domiciliaria; perfil lipídico en 3 meses; cesación tabáquica.', professional: 'Dr. Esteban Quiroga Lara — Cardiólogo', registration: 'RM-11-50211', recordedBy: 'physician1' }
    })
    await clinic.close('E1', 'physician1')
  }
  // Las notas de un encuentro firmado solo se corrigen con enmienda y motivo.
  await clinic.note('E1', 'n1-amend', 'physician1', 'evolution', 'Corrección: el paciente fuma 10 cigarrillos/día (no 5), según confirmación telefónica del familiar.', on(day(2, DATES.e1), '11:00'), { noteKey: 'n1', reason: 'Dato de consumo de tabaco registrado de forma incorrecta' })

  // ── E2 · María López: diabetes ───────────────────────────────────────────────
  const e2 = await clinic.encounter({ key: 'E2', patient: 'p2', provider: 'physician1', facility: 'PRINCIPAL', appointmentKey: 'A2', openedAt: on(DATES.e2, '07:22'), reason: 'Control de diabetes mellitus tipo 2' })
  if (e2.open) {
    await clinic.vitals('E2', 'v1', 'nurse', on(DATES.e2, '07:15'), { temperature: 36.4, systolic: 128, diastolic: 82, heartRate: 76, respiratoryRate: 16, oxygenSaturation: 97, weight: 78, height: 160 })
    await clinic.note('E2', 'n1', 'physician1', 'evolution', 'S: Paciente con DM2 en manejo con metformina; refiere poliuria leve. Sin hipoglucemias.\nO: IMC 30,5. Pulsos pedios presentes, sensibilidad conservada con monofilamento, callosidad plantar en primer metatarsiano derecho.\nA: DM2 en control subóptimo; obesidad grado I.\nP: Metformina 850 mg c/12 h, hemograma, plan nutricional, desbridamiento de callosidad, valoración por endocrinología.', on(DATES.e2, '07:35'))
    await clinic.diagnosis('E2', 'd1', 'physician1', 'E119', 'Diabetes mellitus tipo 2 sin mención de complicación', 'primary', on(DATES.e2, '07:36'))
    await clinic.diagnosis('E2', 'd2', 'physician1', 'E669', 'Obesidad, no especificada', 'secondary', on(DATES.e2, '07:36'))
    await clinic.prescription({
      key: 'RX-P2-1', encounterKey: 'E2', patient: 'p2', by: 'physician1', at: on(DATES.e2, '07:37'), instructions: 'Tomar con el desayuno y la cena.',
      lines: [{ med: 'MET850', doseAmount: 850, route: 'oral', frequencyHours: 12, durationDays: 30, quantity: 60, dosage: '1 tableta (850 mg)', frequency: 'Cada 12 horas' }],
      outcome: { status: 'dispensada', by: 'pharmacist', at: on(DATES.e2, '09:40'), facility: 'NORTE' }
    })
    const collected = on(day(1, DATES.e2), '06:40')
    await clinic.order({ key: 'L-P2-HEMO', encounterKey: 'E2', patient: 'p2', by: 'physician1', type: 'lab', code: '902210', name: 'Hemograma IV', notes: 'Control anual', requestedAt: on(DATES.e2, '07:38'), status: 'completed', startedAt: collected, completedAt: addMinutes(collected, 200) })
    await clinic.labSpecimen({ key: 'S-L-P2-HEMO', orderKey: 'L-P2-HEMO', patient: 'p2', testCode: '902210', status: 'procesada', collectedBy: 'nurse', collectedAt: collected, receivedAt: addMinutes(collected, 30), values: { HGB: '13.2', HCT: '40.1', WBC: '7.8', PLT: '265' }, validate: true })
    await procedure(ctx, state, {
      key: 'PR-P2-DESB', encounterKey: 'E2', patient: 'p2', facility: 'PRINCIPAL', requestedBy: 'physician1', cups: '869101', name: 'Desbridamiento de callosidad plantar', type: 'menor', priority: 'rutinaria', laterality: 'derecha', site: 'Planta del pie, cabeza del primer metatarsiano',
      indication: 'Callosidad plantar en paciente diabética; prevención de úlcera', diagnosis: ['E119', 'Diabetes mellitus tipo 2 sin mención de complicación'], requiresConsent: true, status: 'programado', requestedAt: on(DATES.e2, '07:39'),
      schedule: { at: on(scheduleDate([5], 1, 0, 6), '09:00'), location: 'Sala de procedimientos menores 2', responsible: 'physician3', scheduledBy: 'admissions' }
    })
    await referral(ctx, state, {
      key: 'REF-P2-ENDO', encounterKey: 'E2', patient: 'p2', facility: 'PRINCIPAL', type: 'interna', priority: 'rutinaria', status: 'borrador', reason: 'DM2 con control subóptimo y obesidad',
      summary: 'Mujer de 40 años con DM2 desde 2021, IMC 30,5, en metformina. Se solicita optimización del manejo.', diagnosis: ['E119', 'Diabetes mellitus tipo 2 sin mención de complicación'], service: 'Consulta de endocrinología', specialty: 'ENDO',
      referredBy: 'physician1', createdAt: on(DATES.e2, '07:40')
    })
    await clinic.close('E2', 'physician1')
  }
  await clinic.diagnosis('E2', 'd2-amend', 'physician1', 'E660', 'Obesidad debida a exceso de calorías', 'secondary', on(day(1, DATES.e2), '12:00'), { diagnosisKey: 'd2', reason: 'Se precisa la etiología de la obesidad tras la valoración nutricional' })

  // ── E6 · Luis Cárdenas: urgencias por fractura de radio ──────────────────────
  const e6 = await clinic.encounter({ key: 'E6', patient: 'p6', provider: 'physician3', facility: 'PRINCIPAL', openedAt: at(-12, '21:40'), reason: 'Trauma de muñeca derecha por caída' })
  if (e6.open) {
    await clinic.vitals('E6', 'v1', 'nurse', at(-12, '21:30'), { temperature: 36.4, systolic: 138, diastolic: 86, heartRate: 98, respiratoryRate: 18, oxygenSaturation: 98, weight: 80, height: 175 })
    await clinic.note('E6', 'n1', 'physician3', 'admission', 'Caída de su propia altura apoyando la mano derecha en extensión. Deformidad en dorso de tenedor, sin compromiso neurovascular distal. Se solicita radiografía.', at(-12, '21:50'))
    await clinic.diagnosis('E6', 'd1', 'physician3', 'S525', 'Fractura de la epífisis inferior del radio', 'primary', at(-12, '22:30'))
    await clinic.diagnosis('E6', 'd2', 'physician3', 'W010', 'Caída en el mismo nivel por resbalón, tropezón y traspié — en vivienda', 'secondary', at(-12, '22:30'))
    await clinic.order({ key: 'IMG-P6-RXA', encounterKey: 'E6', patient: 'p6', by: 'physician3', type: 'imaging', code: '873205', name: 'Radiografía de antebrazo (AP y lateral)', priority: 'urgent', notes: 'Trauma con deformidad de muñeca derecha', requestedAt: at(-12, '21:55'), status: 'completed', startedAt: at(-12, '22:05'), completedAt: at(-12, '22:25') })
    await clinic.imagingStudy({ key: 'IS-P6-RXA', orderKey: 'IMG-P6-RXA', studyType: 'Radiografía de antebrazo derecho AP y lateral', modality: 'CR', bodySite: 'Antebrazo derecho', findings: 'Fractura extraarticular de la metáfisis distal del radio con desplazamiento dorsal del fragmento distal y angulación de 20°. Cúbito sin lesiones.', impression: 'Fractura de Colles del radio distal derecho.', performedAt: at(-12, '22:08'), reportedAt: at(-12, '22:25') })
    await procedure(ctx, state, {
      key: 'PR-P6-RED', encounterKey: 'E6', patient: 'p6', facility: 'PRINCIPAL', requestedBy: 'physician3', cups: '793201', name: 'Reducción cerrada de fractura de radio distal', type: 'terapeutico', priority: 'urgente', laterality: 'derecha', site: 'Radio distal derecho',
      indication: 'Fractura de Colles desplazada', diagnosis: ['S525', 'Fractura de la epífisis inferior del radio'], requiresConsent: true, status: 'realizado', requestedAt: at(-12, '22:30'),
      schedule: { at: at(-12, '22:50'), location: 'Sala de yesos — Urgencias', responsible: 'physician3', scheduledBy: 'physician3' },
      consent: { signedBy: 'Luis Fernando Cárdenas Ortiz', relationship: 'Paciente', at: at(-12, '22:45'), recordedBy: 'nurse' },
      performed: { startedAt: at(-12, '23:00'), endedAt: at(-12, '23:35'), by: 'physician3', assistants: 'Enf. Andrea Carolina Ruiz Pineda', anesthesia: 'regional', technique: 'Bloqueo de hematoma con lidocaína al 1 %. Tracción longitudinal, reducción del fragmento e inmovilización con férula braquipalmar de yeso.', findings: 'Reducción satisfactoria en control radiográfico; alineación y longitud radial restablecidas.', complications: 'Ninguna', pathology: false },
      addendum: { by: 'physician3', at: at(-11, '08:00'), content: 'Control a las 9 horas: llenado capilar normal, sin edema distal excesivo, paciente con dolor controlado.' }
    })
    await clinic.prescription({
      key: 'RX-P6-1', encounterKey: 'E6', patient: 'p6', by: 'physician3', at: at(-12, '23:40'), instructions: 'Mantener el brazo elevado. Consultar si hay dedos fríos, morados o adormecidos.',
      lines: [
        { med: 'ACET500', doseAmount: 1000, route: 'oral', frequencyHours: 8, durationDays: 5, quantity: 30, dosage: '2 tabletas (1 g)', frequency: 'Cada 8 horas' },
        { med: 'IBU400', doseAmount: 400, route: 'oral', frequencyHours: 8, durationDays: 3, quantity: 9, dosage: '1 tableta (400 mg)', frequency: 'Cada 8 horas con alimentos' }
      ],
      outcome: { status: 'dispensada', by: 'pharmacist', at: at(-12, '23:58'), facility: 'PRINCIPAL' }
    })
    await clinic.note('E6', 'n2', 'physician3', 'discharge', 'Salida con férula, analgesia y signos de alarma. Control por consulta externa de cirugía en 7 días.', at(-12, '23:50'))
    await clinic.close('E6', 'physician3')
  }

  // ── E4 · Ana Torres: control prenatal ────────────────────────────────────────
  const e4 = await clinic.encounter({ key: 'E4', patient: 'p4', provider: 'physician1', facility: 'PRINCIPAL', appointmentKey: 'A4', openedAt: on(DATES.e4, '07:42'), reason: 'Control prenatal' })
  if (e4.open) {
    await clinic.vitals('E4', 'v1', 'nurse', on(DATES.e4, '07:35'), { temperature: 36.5, systolic: 110, diastolic: 70, heartRate: 84, respiratoryRate: 16, oxygenSaturation: 98, weight: 62, height: 163 })
    await clinic.note('E4', 'n1', 'physician1', 'evolution', 'Primigestante de 20 semanas por FUM, embarazo de curso normal. Movimientos fetales presentes, altura uterina acorde. Se solicita glucosa basal y se refuerzan signos de alarma.', on(DATES.e4, '07:55'))
    await clinic.diagnosis('E4', 'd1', 'physician1', 'Z348', 'Supervisión de otros embarazos normales', 'primary', on(DATES.e4, '07:56'))
    await clinic.order({ key: 'L-P4-GLU', encounterKey: 'E4', patient: 'p4', by: 'physician1', type: 'lab', code: '903841', name: 'Glucosa en suero', notes: 'Tamizaje de diabetes gestacional. Ayuno de 8 horas.', requestedAt: on(DATES.e4, '07:57'), status: 'requested' })
    await clinic.labSpecimen({ key: 'S-L-P4-GLU', orderKey: 'L-P4-GLU', patient: 'p4', testCode: '903841', status: 'pendiente_toma' })
    await clinic.close('E4', 'physician1')
  }

  // ── E5 · Sofía Herrera: faringitis (menor de edad) ───────────────────────────
  const e5 = await clinic.encounter({ key: 'E5', patient: 'p5', provider: 'physician1', facility: 'PRINCIPAL', appointmentKey: 'A5', openedAt: on(DATES.e5, '08:02'), reason: 'Fiebre y odinofagia' })
  if (e5.open) {
    await clinic.vitals('E5', 'v1', 'nurse', on(DATES.e5, '07:56'), { temperature: 38.4, systolic: 100, diastolic: 62, heartRate: 110, respiratoryRate: 22, oxygenSaturation: 97, weight: 28, height: 128 })
    await clinic.note('E5', 'n1', 'physician1', 'evolution', 'Escolar de 10 años con 2 días de fiebre y odinofagia, sin tos. Amígdalas hipertróficas eritematosas sin exudado. Puntaje de Centor modificado 2. Manejo sintomático; se anula fórmula de amoxicilina por presentación inadecuada.', on(DATES.e5, '08:15'))
    await clinic.diagnosis('E5', 'd1', 'physician1', 'J029', 'Faringitis aguda, no especificada', 'primary', on(DATES.e5, '08:16'))
    await clinic.prescription({
      key: 'RX-P5-AMOX', encounterKey: 'E5', patient: 'p5', by: 'physician1', at: on(DATES.e5, '08:17'), instructions: 'Completar el tratamiento.',
      lines: [{ med: 'AMOX500', doseAmount: 500, route: 'oral', frequencyHours: 8, durationDays: 7, quantity: 21, dosage: '1 cápsula (500 mg)', frequency: 'Cada 8 horas' }],
      outcome: { status: 'anulada', at: on(DATES.e5, '08:25'), reason: 'Presentación no adecuada para la edad; además se descarta etiología bacteriana' }
    })
    await clinic.prescription({
      key: 'RX-P5-ACET', encounterKey: 'E5', patient: 'p5', by: 'physician1', at: on(DATES.e5, '08:26'), instructions: 'Administrar solo si hay fiebre mayor de 38 °C o dolor.',
      lines: [{ med: 'ACETJBE', doseAmount: 420, route: 'oral', frequencyHours: 6, durationDays: 3, quantity: 1, dosage: '14 mL (420 mg)', frequency: 'Cada 6 horas si hay fiebre' }],
      outcome: { status: 'dispensada', by: 'pharmacist', at: on(DATES.e5, '09:05'), facility: 'PRINCIPAL' }
    })
    await clinic.order({ key: 'L-P5-URO', encounterKey: 'E5', patient: 'p5', by: 'physician1', type: 'lab', code: '907106', name: 'Uroanálisis', notes: 'Descartar foco urinario', requestedAt: on(DATES.e5, '08:18'), status: 'cancelled', cancel: { by: 'physician1', at: on(DATES.e5, '08:24'), reason: 'Solicitado por error: la paciente no tiene síntomas urinarios' } })
    await clinic.close('E5', 'physician1')
  }

  // ── E7 · Gloria Parra: neumonía hospitalizada (encuentro abierto) ────────────
  await clinic.encounter({ key: 'E7', patient: 'p7', provider: 'physician2', facility: 'PRINCIPAL', openedAt: at(-3, '09:00'), reason: 'Neumonía adquirida en la comunidad' })
  await clinic.vitals('E7', 'v1', 'headNurse', at(-3, '08:42'), { temperature: 38.9, systolic: 102, diastolic: 64, heartRate: 112, respiratoryRate: 28, oxygenSaturation: 88, weight: 58, height: 155 })
  await clinic.vitals('E7', 'v2', 'nurse', at(-1, '06:00'), { temperature: 37.4, systolic: 118, diastolic: 72, heartRate: 92, respiratoryRate: 20, oxygenSaturation: 93 })
  await clinic.note('E7', 'n1', 'physician2', 'admission', 'Paciente de 66 años con 4 días de fiebre, tos productiva y disnea. Estertores en base pulmonar derecha. CURB-65: 2. Se hospitaliza para antibiótico IV, oxígeno y tromboprofilaxis.', at(-3, '09:30'))
  await clinic.diagnosis('E7', 'd1', 'physician2', 'J189', 'Neumonía, no especificada', 'primary', at(-3, '09:31'))
  await clinic.prescription({
    key: 'RX-P7-HOSP', encounterKey: 'E7', patient: 'p7', by: 'physician2', at: at(-3, '09:40'), instructions: 'Tratamiento intrahospitalario.',
    lines: [
      { med: 'CEFTRX1G', doseAmount: 1, route: 'intravenosa', frequencyHours: 12, durationDays: 7, quantity: 14, dosage: '1 g', frequency: 'Cada 12 horas', instructions: 'Diluir en 100 mL de SSN' },
      { med: 'ENOX40', doseAmount: 40, route: 'subcutanea', frequencyHours: 24, durationDays: 7, quantity: 7, dosage: '40 mg', frequency: 'Cada 24 horas' }
    ],
    outcome: { status: 'dispensada', by: 'pharmacist', at: at(-3, '10:30'), facility: 'PRINCIPAL' }
  })
  await clinic.prescription({
    key: 'RX-P7-ANALG', encounterKey: 'E7', patient: 'p7', by: 'physician2', at: at(-1, '07:00'), instructions: 'Solo si hay fiebre o dolor.',
    lines: [{ med: 'ACET500', doseAmount: 500, route: 'oral', frequencyHours: 6, durationDays: 3, quantity: 12, dosage: '1 tableta (500 mg)', frequency: 'Cada 6 horas si hay fiebre' }],
    outcome: { status: 'activa' }
  })
  await clinic.order({ key: 'L-P7-CREA', encounterKey: 'E7', patient: 'p7', by: 'physician2', type: 'lab', code: '903895', name: 'Creatinina en suero', priority: 'urgent', notes: 'Ajuste de dosis de antibiótico', requestedAt: at(-3, '09:35'), status: 'completed', startedAt: at(-3, '09:50'), completedAt: at(-3, '12:40') })
  await clinic.labSpecimen({ key: 'S-L-P7-CREA', orderKey: 'L-P7-CREA', patient: 'p7', testCode: '903895', status: 'procesada', collectedBy: 'nurse', collectedAt: at(-3, '09:50'), receivedAt: at(-3, '10:10'), values: { CREA: '0.9' }, validate: true })
  await clinic.order({ key: 'L-P7-HEMO', encounterKey: 'E7', patient: 'p7', by: 'physician2', type: 'lab', code: '902210', name: 'Hemograma IV', priority: 'stat', notes: 'Control de respuesta a antibiótico', requestedAt: ago(240), status: 'in_progress', startedAt: ago(200) })
  // Resultados preliminares pendientes de validación: alimentan la bandeja del bacteriólogo.
  await clinic.labSpecimen({ key: 'S-L-P7-HEMO', orderKey: 'L-P7-HEMO', patient: 'p7', testCode: '902210', status: 'en_proceso', collectedBy: 'nurse', collectedAt: ago(200), receivedAt: ago(180), values: { HGB: '11.6', HCT: '35.2', WBC: '32.5', PLT: '230' } })

  // ── E8 · María López hoy: encuentro abierto con muestra rechazada y retoma ──
  await clinic.encounter({ key: 'E8', patient: 'p2', provider: 'physician1', facility: 'PRINCIPAL', appointmentKey: 'A6', openedAt: on(DATES.today, '09:04'), reason: 'Revisión de exámenes y epigastralgia' })
  await clinic.vitals('E8', 'v1', 'nurse', on(DATES.today, '08:55'), { temperature: 36.6, systolic: 124, diastolic: 80, heartRate: 78, respiratoryRate: 16, oxygenSaturation: 97, weight: 77.2 })
  await clinic.note('E8', 'n1', 'physician1', 'evolution', 'Refiere epigastralgia urente de 2 semanas asociada a metformina. Se inicia omeprazol y se repite glucosa basal (primera muestra hemolizada).', on(DATES.today, '09:15'))
  await clinic.prescription({
    key: 'RX-P2-OME', encounterKey: 'E8', patient: 'p2', by: 'physician1', at: on(DATES.today, '09:18'), instructions: 'Tomar 30 minutos antes del desayuno.',
    lines: [{ med: 'OME20', doseAmount: 20, route: 'oral', frequencyHours: 24, durationDays: 14, quantity: 14, dosage: '1 cápsula (20 mg)', frequency: 'Cada 24 horas' }],
    outcome: { status: 'activa' }
  })
  await clinic.order({ key: 'L-P2-GLU', encounterKey: 'E8', patient: 'p2', by: 'physician1', type: 'lab', code: '903841', name: 'Glucosa en suero', notes: 'Control de DM2', requestedAt: on(DATES.today, '07:00'), status: 'in_progress', startedAt: on(DATES.today, '07:10') })
  await clinic.labSpecimen({ key: 'S-L-P2-GLU-1', orderKey: 'L-P2-GLU', patient: 'p2', testCode: '903841', status: 'rechazada', collectedBy: 'labTech', collectedAt: on(DATES.today, '07:10'), receivedAt: on(DATES.today, '07:25'), rejection: { reason: 'hemolizada', notes: 'Hemólisis grado 3 visible tras centrifugación', at: on(DATES.today, '07:40') } })
  await clinic.labSpecimen({ key: 'S-L-P2-GLU-2', orderKey: 'L-P2-GLU', patient: 'p2', testCode: '903841', status: 'tomada', collectedBy: 'labTech', collectedAt: on(DATES.today, '08:05'), recollectionOfKey: 'S-L-P2-GLU-1' })
}

interface ProcedureSpec {
  key: string
  encounterKey: string
  patient: PatientKey
  facility: FacilityKey
  requestedBy: string
  cups: string
  name: string
  type: 'menor' | 'diagnostico' | 'terapeutico' | 'quirurgico_ambulatorio'
  priority: 'rutinaria' | 'prioritaria' | 'urgente'
  laterality?: string
  site?: string
  indication: string
  diagnosis: [string, string]
  requiresConsent: boolean
  status: 'solicitado' | 'programado' | 'realizado' | 'cancelado'
  requestedAt: Date
  schedule?: { at: Date; location: string; responsible: string; scheduledBy: string }
  consent?: { signedBy: string; relationship: string; at: Date; recordedBy: string }
  performed?: { startedAt: Date; endedAt: Date; by: string; assistants: string; anesthesia: string; technique: string; findings: string; complications: string; pathology: boolean }
  cancel?: { at: Date; by: string; reason: string }
  addendum?: { by: string; at: Date; content: string }
}

/** Procedimiento en su estado final (los CHECK exigen agenda, consentimiento y ejecución según el estado). */
async function procedure(ctx: SeedContext, state: SeedState, spec: ProcedureSpec): Promise<void> {
  const user = (key?: string) => (key ? state.users[key] : null)
  const { row } = await ctx.ensureById('procedures', spec.key, () => ({
    tenant_id: state.tenantId,
    facility_id: state.facilities[spec.facility],
    encounter_id: state.encounters[spec.encounterKey],
    patient_id: state.patients[spec.patient].id,
    requested_by: state.users[spec.requestedBy],
    cups_code: spec.cups,
    name: spec.name,
    procedure_type: spec.type,
    laterality: spec.laterality ?? 'no_aplica',
    anatomic_site: spec.site ?? null,
    priority: spec.priority,
    indication: spec.indication,
    diagnosis_code: spec.diagnosis[0],
    diagnosis_description: spec.diagnosis[1],
    requires_consent: spec.requiresConsent,
    status: spec.status,
    requested_at: spec.requestedAt,
    scheduled_at: spec.schedule?.at ?? null,
    location: spec.schedule?.location ?? null,
    responsible_professional_id: user(spec.schedule?.responsible),
    scheduled_by: user(spec.schedule?.scheduledBy),
    consent_signed: Boolean(spec.consent),
    consent_signed_by: spec.consent?.signedBy ?? null,
    consent_signer_relationship: spec.consent?.relationship ?? null,
    consent_signed_at: spec.consent?.at ?? null,
    // Sin PDF del consentimiento: la referencia al documento queda nula.
    consent_document_id: null,
    consent_recorded_by: user(spec.consent?.recordedBy),
    started_at: spec.performed?.startedAt ?? null,
    ended_at: spec.performed?.endedAt ?? null,
    performed_by: user(spec.performed?.by),
    assistants: spec.performed?.assistants ?? null,
    anesthesia_type: spec.performed?.anesthesia ?? null,
    technique: spec.performed?.technique ?? null,
    findings: spec.performed?.findings ?? null,
    complications: spec.performed?.complications ?? null,
    pathology_samples_sent: spec.performed ? spec.performed.pathology : null,
    cancelled_at: spec.cancel?.at ?? null,
    cancelled_by: user(spec.cancel?.by),
    cancel_reason: spec.cancel?.reason ?? null,
    created_at: spec.requestedAt
  }))
  if (spec.addendum) {
    await ctx.ensureById('procedure_addenda', `${spec.key}:1`, () => ({
      tenant_id: state.tenantId,
      procedure_id: row.id,
      author_id: state.users[spec.addendum.by],
      content: spec.addendum.content,
      created_at: spec.addendum.at
    }))
  }
}

interface ReferralSpec {
  key: string
  encounterKey: string
  patient: PatientKey
  facility: FacilityKey
  type: 'interna' | 'externa'
  priority: string
  status: 'borrador' | 'enviada' | 'aceptada' | 'atendida'
  reason: string
  summary: string
  diagnosis: [string, string]
  service: string
  specialty?: string
  external?: { name: string; reps: string; city: string }
  referredBy: string
  createdAt: Date
  sentAt?: Date
  acceptedAt?: Date
  decidedBy?: string
  attendedAt?: Date
  counter?: { findings: string; conduct: string; recommendations: string; professional: string; registration: string; recordedBy: string }
}

/** Remisión con consecutivo REM-<año>-<6 dígitos> y contrarreferencia cuando fue atendida. */
async function referral(ctx: SeedContext, state: SeedState, spec: ReferralSpec): Promise<void> {
  const { row } = await ctx.ensureById('referrals', spec.key, async () => ({
    tenant_id: state.tenantId,
    facility_id: state.facilities[spec.facility],
    encounter_id: state.encounters[spec.encounterKey],
    patient_id: state.patients[spec.patient].id,
    number: `REM-${CURRENT_YEAR}-${String(await ctx.nextSequence(state.tenantId, 'referral', CURRENT_YEAR)).padStart(6, '0')}`,
    type: spec.type,
    priority: spec.priority,
    status: spec.status,
    reason: spec.reason,
    clinical_summary: spec.summary,
    diagnosis_code: spec.diagnosis[0],
    diagnosis_description: spec.diagnosis[1],
    requested_service: spec.service,
    target_specialty_id: spec.specialty ? state.specialties[spec.specialty] : null,
    external_institution_name: spec.external?.name ?? null,
    external_reps_code: spec.external?.reps ?? null,
    external_city: spec.external?.city ?? null,
    referred_by: state.users[spec.referredBy],
    sent_at: spec.sentAt ?? null,
    accepted_at: spec.acceptedAt ?? null,
    decided_by: spec.decidedBy ? state.users[spec.decidedBy] : null,
    decision_notes: spec.acceptedAt ? 'Cumple criterios de remisión prioritaria' : null,
    attended_at: spec.attendedAt ?? null,
    created_by: state.users[spec.referredBy],
    created_at: spec.createdAt
  }))
  if (spec.counter) {
    await ctx.ensure('referral_counter_references', { referral_id: row.id }, () => ({
      id: ctx.uid(`referral_counter_references:${spec.key}`),
      tenant_id: state.tenantId,
      findings: spec.counter.findings,
      conduct: spec.counter.conduct,
      recommendations: spec.counter.recommendations,
      responded_at: spec.attendedAt,
      professional_name: spec.counter.professional,
      professional_registration: spec.counter.registration,
      recorded_by: state.users[spec.counter.recordedBy]
    }))
  }
}

/** Camas (máquina de estados por trigger), ingresos, asignaciones y notas de enfermería con enmienda. */
async function seedHospitalization(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  const principal = state.facilities.PRINCIPAL
  const beds = [
    { code: 'H-201', ward: 'Hospitalización adultos — Piso 2', facility: principal },
    { code: 'H-202', ward: 'Hospitalización adultos — Piso 2', facility: principal },
    { code: 'H-203', ward: 'Hospitalización adultos — Piso 2', facility: principal },
    { code: 'H-204', ward: 'Hospitalización adultos — Piso 2', facility: principal },
    { code: 'H-205', ward: 'Hospitalización adultos — Piso 2', facility: principal },
    { code: 'H-206', ward: 'Hospitalización adultos — Piso 2', facility: principal },
    { code: 'OBS-01', ward: 'Observación de urgencias', facility: principal },
    { code: 'OBS-02', ward: 'Observación de urgencias', facility: principal },
    { code: 'N-OBS-01', ward: 'Observación de urgencias', facility: state.facilities.NORTE }
  ]
  const bedIds: Record<string, string> = {}
  const createdBeds = new Set<string>()
  for (const bed of beds) {
    const { row, created } = await ctx.ensure('beds', { tenant_id: tenantId, facility_id: bed.facility, code: bed.code }, () => ({
      id: ctx.uid(`bed:${bed.code}`),
      ward: bed.ward,
      status: 'available',
      status_changed_by: state.users.headNurse
    }))
    bedIds[bed.code] = row.id
    if (created) createdBeds.add(bed.code)
  }
  const transition = async (code: string, status: string, reason: string) =>
    ctx.query('UPDATE "beds" SET "status" = $1, "status_reason" = $2, "status_changed_by" = $3 WHERE "id" = $4', [status, reason, state.users.headNurse, bedIds[code]])

  // Ingreso finalizado (Jorge Ramírez): available → occupied → cleaning.
  const discharged = await ctx.ensureById('admissions', 'ADM-P3', () => ({
    tenant_id: tenantId,
    facility_id: principal,
    patient_id: state.patients.p3.id,
    encounter_id: state.encounters.E3b,
    admitted_by: state.users.physician2,
    status: 'discharged',
    admitted_at: at(-62, '09:00'),
    discharged_at: at(-58, '11:30'),
    created_at: at(-62, '09:00')
  }))
  await ctx.ensureById('bed_assignments', 'ADM-P3:H-202', () => ({
    tenant_id: tenantId,
    facility_id: principal,
    admission_id: discharged.row.id,
    bed_id: bedIds['H-202'],
    assigned_by: state.users.headNurse,
    assigned_at: at(-62, '09:10'),
    released_at: at(-58, '11:30'),
    created_at: at(-62, '09:10')
  }))
  if (createdBeds.has('H-202')) {
    await transition('H-202', 'occupied', 'Ingreso de paciente por exacerbación de EPOC')
    await transition('H-202', 'cleaning', 'Egreso del paciente; limpieza terminal')
  }
  state.admissions['ADM-P3'] = discharged.row.id

  // Ingreso activo (Gloria Parra) desde urgencias.
  const active = await ctx.ensureById('admissions', 'ADM-P7', () => ({
    tenant_id: tenantId,
    facility_id: principal,
    patient_id: state.patients.p7.id,
    encounter_id: state.encounters.E7,
    admitted_by: state.users.physician2,
    status: 'active',
    admitted_at: at(-3, '13:00'),
    created_at: at(-3, '13:00')
  }))
  await ctx.ensureById('bed_assignments', 'ADM-P7:H-201', () => ({
    tenant_id: tenantId,
    facility_id: principal,
    admission_id: active.row.id,
    bed_id: bedIds['H-201'],
    assigned_by: state.users.headNurse,
    assigned_at: at(-3, '13:10'),
    created_at: at(-3, '13:10')
  }))
  if (createdBeds.has('H-201')) await transition('H-201', 'occupied', 'Ingreso desde urgencias')
  if (createdBeds.has('H-204')) await transition('H-204', 'maintenance', 'Cambio del panel de gases medicinales')
  state.admissions['ADM-P7'] = active.row.id

  const notes = [
    { key: 'P3-1', admission: discharged.row.id, by: 'nurse', at: at(-60, '10:00'), content: 'Paciente alerta, con cánula nasal a 2 L/min, SatO2 91 %. Tolera vía oral. Se administra ceftriaxona sin reacciones.' },
    { key: 'P7-1', admission: active.row.id, by: 'nurse', at: at(-3, '14:00'), content: 'Recibo paciente en cama H-201 con oxígeno por cánula nasal a 3 L/min. Acceso venoso periférico en antebrazo izquierdo permeable. Se inicia ceftriaxona.' },
    { key: 'P7-2', admission: active.row.id, by: 'headNurse', at: at(-2, '08:00'), content: 'Ronda de jefatura: paciente estable, afebril desde la madrugada. Escala de Braden 18, riesgo bajo de lesiones por presión.' },
    { key: 'P7-3', admission: active.row.id, by: 'nurse', at: at(-1, '20:00'), content: 'Turno sin novedades. SatO2 93 % con 1 L/min. Deambula con acompañante.' }
  ]
  for (const note of notes) {
    await ctx.ensureById('nursing_notes', note.key, () => ({
      tenant_id: tenantId,
      facility_id: principal,
      admission_id: note.admission,
      author_user_id: state.users[note.by],
      content: note.content,
      created_at: note.at
    }))
  }
  await ctx.ensureById('nursing_note_amendments', 'P7-1:1', () => ({
    tenant_id: tenantId,
    facility_id: principal,
    nursing_note_id: ctx.uid('nursing_notes:P7-1'),
    author_user_id: state.users.nurse,
    content: 'El acceso venoso periférico está en el antebrazo derecho, no en el izquierdo.',
    reason: 'Error de lateralidad en la nota original',
    created_at: at(-3, '15:10')
  }))
}

/** Visitas de urgencias en todos los estados del tablero, con triage inmutable y metas por nivel. */
async function seedEmergency(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  const principal = state.facilities.PRINCIPAL
  const visits: Array<{
    key: string
    patient: PatientKey
    status: string
    arrival: Date
    mode: string
    complaint: string
    companion?: [string, string, string]
    triage?: { level: number; at: Date; by: string; vitals: Record<string, number>; notes: string }
    attention?: { at: Date; by: string }
    encounterKey?: string
    disposition?: { type: string; at: Date; by: string; notes: string }
    admissionKey?: string
    cancelReason?: string
  }> = [
    {
      key: 'EV-P7', patient: 'p7', status: 'egresado', arrival: at(-3, '08:35'), mode: 'ambulancia', complaint: 'Fiebre de 4 días, tos productiva y dificultad para respirar', companion: ['Camilo Andrés Parra', 'Hijo', '3165551802'],
      triage: { level: 2, at: at(-3, '08:42'), by: 'headNurse', vitals: { systolic: 102, diastolic: 64, heartRate: 112, respiratoryRate: 28, temperature: 38.9, oxygenSaturation: 88, glasgow: 15, pain: 4 }, notes: 'Taquipnea y desaturación; prioridad II.' },
      attention: { at: at(-3, '09:00'), by: 'physician2' }, encounterKey: 'E7', disposition: { type: 'hospitalizacion', at: at(-3, '12:45'), by: 'physician2', notes: 'Neumonía CURB-65 2; requiere manejo intrahospitalario.' }, admissionKey: 'ADM-P7'
    },
    {
      key: 'EV-P6', patient: 'p6', status: 'egresado', arrival: at(-12, '21:20'), mode: 'propios_medios', complaint: 'Caída de su propia altura con dolor y deformidad en la muñeca derecha', companion: ['Rosa Elena Ortiz', 'Madre', '3155551702'],
      triage: { level: 3, at: at(-12, '21:28'), by: 'nurse', vitals: { systolic: 138, diastolic: 86, heartRate: 98, respiratoryRate: 18, temperature: 36.4, oxygenSaturation: 98, glasgow: 15, pain: 8 }, notes: 'Deformidad evidente, pulsos distales presentes.' },
      attention: { at: at(-12, '21:40'), by: 'physician3' }, encounterKey: 'E6', disposition: { type: 'alta', at: at(-12, '23:55'), by: 'physician3', notes: 'Reducción exitosa; salida con férula y control por consulta externa.' }
    },
    {
      key: 'EV-P4', patient: 'p4', status: 'en_atencion', arrival: ago(150), mode: 'propios_medios', complaint: 'Dolor pélvico leve y sangrado vaginal escaso; gestación de 21 semanas',
      triage: { level: 3, at: ago(140), by: 'headNurse', vitals: { systolic: 112, diastolic: 72, heartRate: 90, respiratoryRate: 18, temperature: 36.7, oxygenSaturation: 98, glasgow: 15, pain: 3 }, notes: 'Gestante con sangrado escaso, hemodinámicamente estable.' },
      attention: { at: ago(100), by: 'physician1' }
    },
    {
      key: 'EV-P5', patient: 'p5', status: 'en_espera_atencion', arrival: ago(70), mode: 'propios_medios', complaint: 'Persistencia de fiebre al quinto día pese a acetaminofén', companion: ['Claudia Patricia Díaz Rueda', 'Madre', '3145551602'],
      triage: { level: 4, at: ago(60), by: 'nurse', vitals: { systolic: 102, diastolic: 64, heartRate: 104, respiratoryRate: 22, temperature: 38.2, oxygenSaturation: 97, glasgow: 15, pain: 3 }, notes: 'Buen estado general, hidratada.' }
    },
    { key: 'EV-P8', patient: 'p8', status: 'en_espera_triage', arrival: ago(15), mode: 'propios_medios', complaint: 'Dolor abdominal en fosa ilíaca derecha de 12 horas con náuseas' },
    { key: 'EV-P1', patient: 'p1', status: 'cancelado', arrival: at(-25, '19:10'), mode: 'propios_medios', complaint: 'Cefalea y cifras tensionales elevadas en casa', cancelReason: 'El paciente se retiró voluntariamente antes del triage' }
  ]

  for (const visit of visits) {
    const triage = visit.triage
    const waitMinutes = visit.attention ? minutesBetween(visit.arrival, visit.attention.at) : null
    await ctx.ensureById('emergency_visits', visit.key, () => ({
      tenant_id: tenantId,
      facility_id: principal,
      patient_id: state.patients[visit.patient].id,
      encounter_id: visit.encounterKey ? state.encounters[visit.encounterKey] : null,
      status: visit.status,
      arrival_at: visit.arrival,
      arrival_mode: visit.mode,
      chief_complaint: visit.complaint,
      companion_name: visit.companion?.[0] ?? null,
      companion_relationship: visit.companion?.[1] ?? null,
      companion_phone: visit.companion?.[2] ?? null,
      triage_level: triage?.level ?? null,
      first_triaged_at: triage?.at ?? null,
      last_triaged_at: triage?.at ?? null,
      attention_started_at: visit.attention?.at ?? null,
      attention_triage_level: visit.attention ? triage.level : null,
      attention_wait_minutes: waitMinutes,
      attention_within_target: waitMinutes === null ? null : waitMinutes <= TRIAGE_TARGET_MINUTES[triage.level as 1 | 2 | 3 | 4 | 5],
      attending_user_id: visit.attention ? state.users[visit.attention.by] : null,
      disposition: visit.disposition?.type ?? null,
      disposition_at: visit.disposition?.at ?? null,
      disposition_notes: visit.disposition?.notes ?? null,
      disposition_by: visit.disposition ? state.users[visit.disposition.by] : null,
      admission_id: visit.admissionKey ? state.admissions[visit.admissionKey] : null,
      cancel_reason: visit.cancelReason ?? null,
      created_by: state.users.admissions,
      created_at: visit.arrival
    }))
    if (triage) {
      await ctx.ensureById('emergency_triages', `${visit.key}:1`, () => ({
        tenant_id: tenantId,
        visit_id: ctx.uid(`emergency_visits:${visit.key}`),
        level: triage.level,
        systolic: triage.vitals.systolic,
        diastolic: triage.vitals.diastolic,
        heart_rate: triage.vitals.heartRate,
        respiratory_rate: triage.vitals.respiratoryRate,
        temperature: triage.vitals.temperature,
        oxygen_saturation: triage.vitals.oxygenSaturation,
        glasgow: triage.vitals.glasgow,
        pain_score: triage.vitals.pain,
        notes: triage.notes,
        classified_by: state.users[triage.by],
        classified_at: triage.at,
        created_at: triage.at
      }))
    }
  }
}

/** Planes de seguimiento por programa (crónicos, gestantes, posoperatorio) con sus tareas. */
async function seedFollowUp(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  const plans = [
    { key: 'FU-P1', patient: 'p1' as PatientKey, encounter: 'E1', category: 'hipertension', title: 'Programa de riesgo cardiovascular', goal: 'Lograr PA < 130/80 mmHg, cesación tabáquica y LDL en meta en 6 meses.', dx: ['I10', 'Hipertensión esencial (primaria)'], responsible: 'physician1', start: DATES.e1, end: day(170, DATES.e1), status: 'activo' },
    { key: 'FU-P2', patient: 'p2' as PatientKey, encounter: 'E2', category: 'diabetes', title: 'Programa de diabetes', goal: 'HbA1c < 7 % y reducción del 5 % del peso corporal.', dx: ['E119', 'Diabetes mellitus tipo 2 sin mención de complicación'], responsible: 'physician1', start: DATES.e2, end: day(365, DATES.e2), status: 'activo' },
    { key: 'FU-P4', patient: 'p4' as PatientKey, encounter: 'E4', category: 'gestante', title: 'Control prenatal', goal: 'Gestación a término sin complicaciones; controles mensuales completos.', dx: ['Z348', 'Supervisión de otros embarazos normales'], responsible: 'physician1', start: DATES.e4, end: day(140, DATES.e4), status: 'activo' },
    { key: 'FU-P3', patient: 'p3' as PatientKey, encounter: 'E3', category: 'cronico', title: 'Seguimiento de EPOC', goal: 'Disminuir exacerbaciones y hospitalizaciones en el año.', dx: ['J449', 'Enfermedad pulmonar obstructiva crónica, no especificada'], responsible: 'physician2', start: DATES.e3, end: null, status: 'en_pausa', reason: 'En espera de la contrarreferencia de neumología' },
    { key: 'FU-P6', patient: 'p6' as PatientKey, encounter: 'E6', category: 'post_operatorio', title: 'Seguimiento de fractura de radio distal', goal: 'Consolidación sin desplazamiento y recuperación funcional de la muñeca.', dx: ['S525', 'Fractura de la epífisis inferior del radio'], responsible: 'physician3', start: day(-12), end: day(-1), status: 'completado', closedAt: at(-1, '10:00') }
  ]
  for (const plan of plans) {
    await ctx.ensureById('follow_up_plans', plan.key, () => ({
      tenant_id: tenantId,
      facility_id: state.facilities.PRINCIPAL,
      patient_id: state.patients[plan.patient].id,
      encounter_id: state.encounters[plan.encounter],
      category: plan.category,
      title: plan.title,
      goal: plan.goal,
      diagnosis_code: plan.dx[0],
      diagnosis_description: plan.dx[1],
      responsible_user_id: state.users[plan.responsible],
      start_date: plan.start,
      expected_end_date: plan.end,
      status: plan.status,
      status_reason: plan.reason ?? null,
      closed_at: plan.closedAt ?? null,
      created_by: state.users[plan.responsible]
    }))
  }
  const tasks = [
    { key: 'FU-P1:lab', plan: 'FU-P1', patient: 'p1', type: 'laboratorio', title: 'Glucosa y creatinina basales', due: day(1, DATES.e1), assigned: 'nurse', status: 'realizada', result: 'Glucosa 112 mg/dL, creatinina 1,05 mg/dL.', doneAt: on(day(1, DATES.e1), '12:00') },
    { key: 'FU-P1:call', plan: 'FU-P1', patient: 'p1', type: 'llamada', title: 'Llamada de adherencia y cesación tabáquica', due: day(10, DATES.e1), assigned: 'nurse', status: 'omitida', result: 'No contestó en tres intentos; se reprograma en el control presencial.', doneAt: on(day(10, DATES.e1), '16:00') },
    { key: 'FU-P1:control', plan: 'FU-P1', patient: 'p1', type: 'control', title: 'Control médico con resultados', due: DATES.p1Control, assigned: 'physician1', status: 'pendiente' },
    { key: 'FU-P2:edu', plan: 'FU-P2', patient: 'p2', type: 'educacion', title: 'Taller de alimentación saludable y conteo de carbohidratos', due: day(5, DATES.e2), assigned: 'nurse', status: 'realizada', result: 'Asistió al taller grupal; recibe guía de porciones.', doneAt: on(day(5, DATES.e2), '11:00') },
    { key: 'FU-P2:hba1c', plan: 'FU-P2', patient: 'p2', type: 'laboratorio', title: 'Hemoglobina glicosilada trimestral', due: day(75, DATES.e2), assigned: 'physician1', status: 'pendiente' },
    { key: 'FU-P2:overdue', plan: 'FU-P2', patient: 'p2', type: 'visita_domiciliaria', title: 'Visita de valoración de pie diabético', due: day(-2), assigned: 'nurse', status: 'pendiente' },
    { key: 'FU-P4:control', plan: 'FU-P4', patient: 'p4', type: 'control', title: 'Control prenatal semana 21', due: DATES.p4Prenatal, assigned: 'physician1', status: 'pendiente' },
    { key: 'FU-P6:control', plan: 'FU-P6', patient: 'p6', type: 'control', title: 'Control radiográfico a los 10 días', due: day(-2), assigned: 'physician3', status: 'realizada', result: 'Fractura alineada; se cambia férula por yeso cerrado.', doneAt: at(-2, '10:30') },
    { key: 'FU-P6:med', plan: 'FU-P6', patient: 'p6', type: 'medicacion', title: 'Verificar adherencia a la analgesia', due: day(-9), assigned: 'nurse', status: 'realizada', result: 'Dolor 2/10 con acetaminofén; suspendió ibuprofeno al tercer día.', doneAt: at(-9, '15:00') }
  ]
  for (const task of tasks) {
    await ctx.ensureById('follow_up_tasks', task.key, () => ({
      tenant_id: tenantId,
      plan_id: ctx.uid(`follow_up_plans:${task.plan}`),
      patient_id: state.patients[task.patient as PatientKey].id,
      task_type: task.type,
      title: task.title,
      due_date: task.due,
      assigned_to: state.users[task.assigned],
      status: task.status,
      result: task.result ?? null,
      completed_at: task.doneAt ?? null,
      completed_by: task.doneAt ? state.users[task.assigned] : null,
      created_by: state.users[plans.find(plan => plan.key === task.plan).responsible]
    }))
  }
}

async function seedCareNotifications(state: SeedState, clinic: Clinic): Promise<void> {
  const p = state.patients
  await clinic.notify('critical-P7-WBC', {
    recipient: state.users.physician2, patient: 'p7', type: 'result', priority: 'high', title: 'Resultado crítico de laboratorio',
    body: `Hemograma de ${p.p7.fullName}: Recuento de leucocitos 32.5 10³/µL (valor crítico).`, link: `/clinical/orders/${state.orders['L-P7-HEMO']}`,
    resourceType: 'clinical_order', resourceId: state.orders['L-P7-HEMO'], data: { values: ['Recuento de leucocitos: 32.5 10³/µL'] }, createdAt: ago(170)
  })
  await clinic.notify('result-P1', {
    recipient: p.p1.userId, patient: 'p1', type: 'result', title: 'Tus resultados de laboratorio están listos',
    body: 'Ya puedes consultar los resultados de glucosa y creatinina en el portal.', link: '/portal/results', resourceType: 'clinical_order', resourceId: state.orders['L-P1-GLU'],
    createdAt: on(day(1, DATES.e1), '09:15'), read: true
  })
  await clinic.notify('appointment-P1', {
    recipient: p.p1.userId, patient: 'p1', type: 'appointment', title: 'Recordatorio de cita',
    body: `Tienes cita de control con el Dr. Juan Pablo Moreno el ${DATES.p1Control} a las 7:20 a. m. en la Sede Principal.`, link: '/portal/appointments',
    resourceType: 'appointment', resourceId: state.appointments.A7, createdAt: ago(60 * 24)
  })
  await clinic.notify('referral-P3', {
    recipient: p.p3.userId, patient: 'p3', type: 'referral', title: 'Remisión enviada',
    body: 'Tu remisión a neumología fue enviada al Hospital Regional del Norte. Te contactarán para asignar la cita.', link: '/portal/referrals', createdAt: on(DATES.e3, '14:40'), read: true
  })
  await clinic.notify('procedure-P2', {
    recipient: p.p2.userId, patient: 'p2', type: 'procedure', title: 'Procedimiento programado',
    body: 'Tu desbridamiento de callosidad plantar quedó programado en la sala de procedimientos menores 2. Recuerda firmar el consentimiento ese día.', link: '/portal/procedures', createdAt: on(DATES.e2, '10:00')
  })
  await clinic.notify('followup-P1', {
    recipient: state.users.nurse, patient: 'p1', type: 'follow_up', title: 'Tarea de seguimiento omitida',
    body: 'La llamada de adherencia del programa cardiovascular de Carlos Martínez quedó omitida.', createdAt: on(day(10, DATES.e1), '16:05'), read: true
  })
  await clinic.notify('emergency-P8', {
    recipient: state.users.headNurse, type: 'emergency', priority: 'high', title: 'Paciente en espera de triage',
    body: 'Hay 1 paciente en sala de espera sin clasificar en Urgencias Sede Principal.', link: '/emergency/board', createdAt: ago(10)
  })
}
