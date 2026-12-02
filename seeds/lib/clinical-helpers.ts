import { MIN_SUBSTANCE_MATCH_LENGTH } from 'src/allergy/constants/allergy.constants'
import { findDrugClassMatch } from 'src/allergy/utils/drug-class.util'
import { ageInYears, formatRange, interpretValue, selectRange } from 'src/lab/services/lab-interpretation.util'
import { LabReferenceRange } from 'src/lab/model/lab-reference-range.entity'
import { FacilityKey, PatientKey } from '../data/people'
import { SeedContext } from './seed-context'
import { DispenseEvent, SeedState } from './state'
import { CURRENT_YEAR, addMinutes } from './time'

/** Mismo criterio de coincidencia de texto que AllergyService. */
const normalize = (value: string | null | undefined): string =>
  (value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
const textMatches = (a: string, b: string): boolean => {
  if (!a || !b) return false
  if (a === b) return true
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a]
  return shorter.length >= MIN_SUBSTANCE_MATCH_LENGTH && longer.includes(shorter)
}

export interface EncounterSpec {
  key: string
  patient: PatientKey
  provider: string
  facility: FacilityKey
  openedAt: Date
  reason: string
  appointmentKey?: string
}

/**
 * Helpers que replican las reglas de los servicios clínicos para que los datos sembrados
 * sean los mismos que produciría la API (sin pasar por HTTP).
 */
export class Clinic {
  constructor(
    private readonly ctx: SeedContext,
    private readonly state: SeedState
  ) {}

  private get tenantId(): string {
    return this.state.tenantId
  }

  private patient(key: PatientKey): string {
    return this.state.patients[key].id
  }

  /** Abre el encuentro; retorna su estado actual para decidir si aún admite registros. */
  async encounter(spec: EncounterSpec): Promise<{ id: string; open: boolean }> {
    const { row } = await this.ctx.ensureById('encounters', spec.key, () => ({
      tenant_id: this.tenantId,
      facility_id: this.state.facilities[spec.facility],
      patient_id: this.patient(spec.patient),
      provider_user_id: this.state.users[spec.provider],
      appointment_id: spec.appointmentKey ? this.state.appointments[spec.appointmentKey] : null,
      reason: spec.reason,
      status: 'open',
      opened_at: spec.openedAt,
      opened_by: this.state.users[spec.provider],
      created_at: spec.openedAt
    }))
    this.state.encounters[spec.key] = row.id
    this.encounterFacilities.set(spec.key, row.facility_id)
    return { id: row.id, open: row.status === 'open' }
  }

  /** Firma del encuentro por su propio profesional (el trigger exige diagnóstico principal vigente). */
  async close(encounterKey: string, provider: string): Promise<void> {
    await this.ctx.query(
      `UPDATE "encounters" SET "status" = 'closed', "closed_at" = now(), "closed_by" = $1, "updated_at" = now()
       WHERE "id" = $2 AND "status" = 'open'`,
      [this.state.users[provider], this.state.encounters[encounterKey]]
    )
  }

  async vitals(encounterKey: string, key: string, by: string, measuredAt: Date, values: Record<string, number>): Promise<void> {
    await this.ctx.ensureById('vital_signs', `${encounterKey}:${key}`, () => ({
      tenant_id: this.tenantId,
      facility_id: this.facilityOf(encounterKey),
      encounter_id: this.state.encounters[encounterKey],
      recorded_by: this.state.users[by],
      measured_at: measuredAt,
      temperature: values.temperature,
      systolic: values.systolic,
      diastolic: values.diastolic,
      heart_rate: values.heartRate,
      respiratory_rate: values.respiratoryRate,
      oxygen_saturation: values.oxygenSaturation,
      weight: values.weight,
      height: values.height,
      created_at: measuredAt
    }))
  }

  async note(encounterKey: string, key: string, by: string, type: 'evolution' | 'admission' | 'discharge', content: string, createdAt: Date, amends?: { noteKey: string; reason: string }): Promise<void> {
    await this.ctx.ensureById('clinical_notes', `${encounterKey}:${key}`, () => ({
      tenant_id: this.tenantId,
      facility_id: this.facilityOf(encounterKey),
      encounter_id: this.state.encounters[encounterKey],
      author_user_id: this.state.users[by],
      note_type: type,
      content,
      amends_note_id: amends ? this.ctx.uid(`clinical_notes:${encounterKey}:${amends.noteKey}`) : null,
      amendment_reason: amends?.reason ?? null,
      created_at: createdAt
    }))
  }

  async diagnosis(encounterKey: string, key: string, by: string, code: string, description: string, type: 'primary' | 'secondary', at: Date, amends?: { diagnosisKey: string; reason: string }): Promise<void> {
    await this.ctx.ensureById('diagnoses', `${encounterKey}:${key}`, () => ({
      tenant_id: this.tenantId,
      facility_id: this.facilityOf(encounterKey),
      encounter_id: this.state.encounters[encounterKey],
      code,
      description,
      diagnosis_type: type,
      diagnosed_by: this.state.users[by],
      diagnosed_at: at,
      amends_diagnosis_id: amends ? this.ctx.uid(`diagnoses:${encounterKey}:${amends.diagnosisKey}`) : null,
      amendment_reason: amends?.reason ?? null,
      created_at: at
    }))
  }

  /**
   * Prescripción con las validaciones de PharmacyService: sin conflicto con alergias activas,
   * dosificación estructurada y dosis diaria ≤ máxima del medicamento. Quien dispensa no puede ser quien prescribe.
   */
  async prescription(spec: {
    key: string
    encounterKey: string
    patient: PatientKey
    by: string
    at: Date
    instructions: string
    lines: Array<{ med: string; doseAmount: number; route: string; frequencyHours: number; durationDays: number; quantity: number; dosage: string; frequency: string; instructions?: string }>
    outcome: { status: 'activa' } | { status: 'dispensada'; by: string; at: Date; facility: FacilityKey } | { status: 'anulada'; at: Date; reason: string }
  }): Promise<string> {
    await this.assertNoAllergyConflict(spec.patient, spec.lines.map(line => line.med))
    for (const line of spec.lines) {
      const medication = this.state.medications[line.med]
      const daily = Math.round(((line.doseAmount * 24) / line.frequencyHours) * 1000) / 1000
      if (medication.maxDailyDose && daily > medication.maxDailyDose) throw new Error(`Max daily dose exceeded for ${medication.name}: ${daily}`)
    }
    const outcome = spec.outcome
    if (outcome.status === 'dispensada' && outcome.by === spec.by) throw new Error('Separation of duties: the prescriber cannot dispense')

    const { row, created } = await this.ctx.ensureById('prescriptions', spec.key, () => ({
      tenant_id: this.tenantId,
      facility_id: this.facilityOf(spec.encounterKey),
      encounter_id: this.state.encounters[spec.encounterKey],
      patient_id: this.patient(spec.patient),
      prescribed_by: this.state.users[spec.by],
      instructions: spec.instructions,
      created_at: spec.at,
      status: outcome.status,
      dispensed_at: outcome.status === 'dispensada' ? outcome.at : null,
      dispensed_by: outcome.status === 'dispensada' ? this.state.users[outcome.by] : null,
      cancelled_at: outcome.status === 'anulada' ? outcome.at : null,
      cancelled_by: outcome.status === 'anulada' ? this.state.users[spec.by] : null,
      cancel_reason: outcome.status === 'anulada' ? outcome.reason : null
    }))
    for (const [index, line] of spec.lines.entries()) {
      const medication = this.state.medications[line.med]
      await this.ctx.ensureById('prescription_lines', `${spec.key}:${index}`, () => ({
        prescription_id: row.id,
        medication_id: medication.id,
        dosage: line.dosage,
        frequency: line.frequency,
        quantity: line.quantity,
        instructions: line.instructions ?? null,
        created_at: spec.at,
        dose_amount: line.doseAmount,
        dose_unit: medication.doseUnit,
        route: line.route,
        frequency_hours: line.frequencyHours,
        duration_days: line.durationDays
      }))
      if (outcome.status === 'dispensada' && created) {
        const event: DispenseEvent = { facility: outcome.facility, medicationCode: line.med, quantity: line.quantity, prescriptionId: row.id, at: outcome.at, by: this.state.users[outcome.by] }
        this.state.dispenses.push(event)
      }
    }
    return row.id
  }

  private async assertNoAllergyConflict(patient: PatientKey, medicationCodes: string[]): Promise<void> {
    const allergies = await this.ctx.query(
      `SELECT "id", "substance", "medication_id" FROM "patient_allergies"
       WHERE "patient_id" = $1 AND "no_known_allergies" = false AND "clinical_status" = 'active'
         AND "verification_status" IN ('unconfirmed', 'confirmed')`,
      [this.patient(patient)]
    )
    for (const code of medicationCodes) {
      const medication = this.state.medications[code]
      for (const allergy of allergies) {
        const substance = normalize(allergy.substance)
        const conflict =
          allergy.medication_id === medication.id ||
          textMatches(substance, normalize(medication.activeIngredient)) ||
          textMatches(substance, normalize(medication.name)) ||
          findDrugClassMatch(allergy.substance, `${medication.activeIngredient} ${medication.name}`) !== null
        if (conflict) throw new Error(`Allergy conflict: ${medication.name} ↔ ${allergy.substance} (patient ${patient})`)
      }
    }
  }

  /** Orden clínica con el ciclo de vida que exige chk_clinical_orders_lifecycle. */
  async order(spec: {
    key: string
    encounterKey: string
    patient: PatientKey
    by: string
    type: 'lab' | 'imaging'
    code: string
    name: string
    priority?: 'routine' | 'urgent' | 'stat'
    notes: string
    requestedAt: Date
    status: 'requested' | 'in_progress' | 'completed' | 'cancelled'
    startedAt?: Date
    completedAt?: Date
    cancel?: { by: string; at: Date; reason: string }
  }): Promise<string> {
    const { row } = await this.ctx.ensureById('clinical_orders', spec.key, () => ({
      tenant_id: this.tenantId,
      facility_id: this.facilityOf(spec.encounterKey),
      encounter_id: this.state.encounters[spec.encounterKey],
      patient_id: this.patient(spec.patient),
      ordered_by: this.state.users[spec.by],
      order_type: spec.type,
      code: spec.code,
      name: spec.name,
      priority: spec.priority ?? 'routine',
      status: spec.status,
      clinical_notes: spec.notes,
      requested_at: spec.requestedAt,
      started_at: ['in_progress', 'completed'].includes(spec.status) ? spec.startedAt : null,
      completed_at: spec.status === 'completed' ? spec.completedAt : null,
      cancelled_at: spec.cancel?.at ?? null,
      cancelled_by: spec.cancel ? this.state.users[spec.cancel.by] : null,
      cancel_reason: spec.cancel?.reason ?? null,
      created_at: spec.requestedAt
    }))
    this.state.orders[spec.key] = row.id
    return row.id
  }

  /**
   * Muestra de laboratorio (accesión LAB<año><7 dígitos>) y resultados en dos etapas:
   * preliminar (técnico) y final validada por un bacteriólogo distinto (LabResultService.validate).
   */
  async labSpecimen(spec: {
    key: string
    orderKey: string
    patient: PatientKey
    testCode: string
    status: 'pendiente_toma' | 'tomada' | 'recibida' | 'en_proceso' | 'procesada' | 'rechazada'
    collectedBy?: string
    collectedAt?: Date
    receivedAt?: Date
    rejection?: { reason: string; notes: string; at: Date }
    recollectionOfKey?: string
    values?: Record<string, string>
    validate?: boolean
  }): Promise<{ criticals: string[] }> {
    const test = this.state.labTests[spec.testCode]
    const order = await this.ctx.query('SELECT "facility_id", "requested_at" FROM "clinical_orders" WHERE "id" = $1', [this.state.orders[spec.orderKey]])
    const facilityId = order[0].facility_id
    const labTech = this.state.users.labTech
    const supervisor = this.state.users.labSupervisor
    const after = (minutes: number) => addMinutes(spec.receivedAt ?? spec.collectedAt ?? new Date(), minutes)
    const reached = (status: string) => {
      const flow = ['pendiente_toma', 'tomada', 'recibida', 'en_proceso', 'procesada']
      return spec.status !== 'rechazada' && flow.indexOf(spec.status) >= flow.indexOf(status)
    }
    const { row } = await this.ctx.ensureById('lab_specimens', spec.key, async () => ({
      tenant_id: this.tenantId,
      facility_id: facilityId,
      order_id: this.state.orders[spec.orderKey],
      test_id: test.id,
      accession_number: `LAB${CURRENT_YEAR}${String(await this.ctx.nextSequence(this.tenantId, 'lab_specimen', CURRENT_YEAR)).padStart(7, '0')}`,
      specimen_type: test.specimenType,
      container: test.container,
      status: spec.status,
      collected_by: spec.collectedAt ? this.state.users[spec.collectedBy ?? 'labTech'] : null,
      collected_at: spec.collectedAt ?? null,
      received_by: reached('recibida') || (spec.status === 'rechazada' && spec.receivedAt) ? labTech : null,
      received_at: reached('recibida') || (spec.status === 'rechazada' && spec.receivedAt) ? spec.receivedAt : null,
      processing_started_at: reached('en_proceso') ? after(20) : null,
      processed_at: reached('procesada') ? after(150) : null,
      rejected_by: spec.rejection ? labTech : null,
      rejected_at: spec.rejection?.at ?? null,
      rejection_reason: spec.rejection?.reason ?? null,
      rejection_notes: spec.rejection?.notes ?? null,
      recollection_of_id: spec.recollectionOfKey ? this.ctx.uid(`lab_specimens:${spec.recollectionOfKey}`) : null,
      created_by: labTech,
      created_at: order[0].requested_at
    }))

    const criticals: string[] = []
    if (!spec.values) return { criticals }
    const patientAge = ageInYears(this.state.patients[spec.patient].birthDate, spec.receivedAt ?? new Date())
    for (const analyte of test.analytes) {
      const value = spec.values[analyte.code]
      if (value === undefined) continue
      // Mismo cálculo de interpretación/rango que LabResultService.capture (el paciente no registra sexo).
      const range = selectRange(analyte.ranges as unknown as LabReferenceRange[], null, patientAge)
      const interpretation = interpretValue(value, range)
      if (interpretation === 'critical') criticals.push(`${analyte.name}: ${value} ${analyte.unit ?? ''}`.trim())
      const preliminary = await this.ctx.ensureById('lab_results', `${spec.key}:${analyte.code}:preliminary`, () => ({
        tenant_id: this.tenantId,
        facility_id: facilityId,
        order_id: this.state.orders[spec.orderKey],
        analyte_code: analyte.code,
        analyte_name: analyte.name,
        value,
        unit: analyte.unit,
        reference_range: formatRange(range) ?? null,
        interpretation,
        status: 'preliminary',
        reported_by: labTech,
        reported_at: after(90),
        created_at: after(90)
      }))
      await this.ctx.ensure('lab_specimen_results', { lab_result_id: preliminary.row.id }, () => ({
        id: this.ctx.uid(`lab_specimen_results:${spec.key}:${analyte.code}:preliminary`),
        tenant_id: this.tenantId,
        specimen_id: row.id,
        analyte_id: analyte.id,
        stage: 'preliminary',
        is_critical: interpretation === 'critical',
        created_by: labTech,
        created_at: after(90)
      }))
      if (!spec.validate) continue
      if (supervisor === labTech) throw new Error('Separation of duties: the capturer cannot validate')
      const final = await this.ctx.ensureById('lab_results', `${spec.key}:${analyte.code}:final`, () => ({
        tenant_id: this.tenantId,
        facility_id: facilityId,
        order_id: this.state.orders[spec.orderKey],
        analyte_code: analyte.code,
        analyte_name: analyte.name,
        value,
        unit: analyte.unit,
        reference_range: formatRange(range) ?? null,
        interpretation,
        status: 'final',
        reported_by: supervisor,
        reported_at: after(140),
        amends_result_id: preliminary.row.id,
        amendment_reason: 'Validación por bacteriólogo',
        created_at: after(140)
      }))
      await this.ctx.ensure('lab_specimen_results', { lab_result_id: final.row.id }, () => ({
        id: this.ctx.uid(`lab_specimen_results:${spec.key}:${analyte.code}:final`),
        tenant_id: this.tenantId,
        specimen_id: row.id,
        analyte_id: analyte.id,
        stage: 'final',
        is_critical: interpretation === 'critical',
        created_by: supervisor,
        created_at: after(140)
      }))
    }
    return { criticals }
  }

  async imagingStudy(spec: { key: string; orderKey: string; studyType: string; modality: string; bodySite: string; findings: string; impression: string; performedAt: Date; reportedAt: Date }): Promise<void> {
    const order = await this.ctx.query('SELECT "facility_id" FROM "clinical_orders" WHERE "id" = $1', [this.state.orders[spec.orderKey]])
    await this.ctx.ensureById('imaging_studies', spec.key, () => ({
      tenant_id: this.tenantId,
      facility_id: order[0].facility_id,
      order_id: this.state.orders[spec.orderKey],
      study_type: spec.studyType,
      modality: spec.modality,
      body_site: spec.bodySite,
      findings: spec.findings,
      impression: spec.impression,
      performed_at: spec.performedAt,
      status: 'final',
      reported_by: this.state.users.imaging,
      reported_at: spec.reportedAt,
      created_at: spec.reportedAt
    }))
  }

  async notify(key: string, spec: { recipient: string; patient?: PatientKey; type: string; title: string; body: string; link?: string; priority?: string; resourceType?: string; resourceId?: string; data?: object; createdAt: Date; read?: boolean }): Promise<void> {
    await this.ctx.ensureById('notifications', key, () => ({
      tenant_id: this.tenantId,
      recipient_user_id: spec.recipient,
      patient_id: spec.patient ? this.patient(spec.patient) : null,
      type: spec.type,
      title: spec.title,
      body: spec.body,
      link: spec.link ?? null,
      priority: spec.priority ?? 'normal',
      resource_type: spec.resourceType ?? null,
      resource_id: spec.resourceId ?? null,
      data: spec.data ?? null,
      read_at: spec.read ? addMinutes(spec.createdAt, 90) : null,
      created_at: spec.createdAt
    }))
  }

  private readonly encounterFacilities = new Map<string, string>()

  facilityOf(encounterKey: string): string {
    const facilityId = this.encounterFacilities.get(encounterKey)
    if (!facilityId) throw new Error(`Encounter ${encounterKey} must be created before its records`)
    return facilityId
  }
}
