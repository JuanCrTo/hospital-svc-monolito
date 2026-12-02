import { computeLine, fromCents, sumTotals, toCents } from 'src/billing/utils/money.util'
import { SEPARATION_OF_DUTIES_RULES } from 'src/iam/constants/separation-of-duties.constants'
import { FacilityKey, PatientKey } from '../data/people'
import { SeedContext } from '../lib/seed-context'
import { SeedState } from '../lib/state'
import { CURRENT_YEAR, addBusinessDays, addMinutes, at, day } from '../lib/time'
import { TARIFFS } from './02-catalogs'

// ── Inventario ─────────────────────────────────────────────────────────────────

const LOTS: Array<{ facility: FacilityKey; med: string; lot: string; expiresIn: number; received: number; unitCost: number; adjustment?: { quantity: number; reason: string } }> = [
  { facility: 'PRINCIPAL', med: 'ACET500', lot: 'ACE-2405-A', expiresIn: 420, received: 500, unitCost: 85, adjustment: { quantity: -4, reason: 'Ajuste por inventario físico: blíster deteriorado por humedad' } },
  { facility: 'PRINCIPAL', med: 'ACETJBE', lot: 'ACJ-2407-B', expiresIn: 300, received: 60, unitCost: 4200 },
  { facility: 'PRINCIPAL', med: 'IBU400', lot: 'IBU-2402-C', expiresIn: 500, received: 400, unitCost: 120 },
  { facility: 'PRINCIPAL', med: 'AMOX500', lot: 'AMX-2401-D', expiresIn: 200, received: 300, unitCost: 260 },
  { facility: 'PRINCIPAL', med: 'LOS50', lot: 'LOS-2311-E', expiresIn: 40, received: 60, unitCost: 150 },
  { facility: 'PRINCIPAL', med: 'LOS50', lot: 'LOS-2408-F', expiresIn: 600, received: 300, unitCost: 145 },
  { facility: 'PRINCIPAL', med: 'MET850', lot: 'MET-2406-G', expiresIn: 380, received: 200, unitCost: 95 },
  { facility: 'PRINCIPAL', med: 'OME20', lot: 'OME-2405-H', expiresIn: 450, received: 300, unitCost: 110 },
  { facility: 'PRINCIPAL', med: 'SALB100', lot: 'SAL-2404-I', expiresIn: 330, received: 40, unitCost: 9800 },
  { facility: 'PRINCIPAL', med: 'CEFTRX1G', lot: 'CEF-2406-J', expiresIn: 365, received: 100, unitCost: 4500 },
  { facility: 'PRINCIPAL', med: 'ENOX40', lot: 'ENX-2407-K', expiresIn: 280, received: 80, unitCost: 15800 },
  { facility: 'NORTE', med: 'ACET500', lot: 'ACE-2406-N', expiresIn: 460, received: 200, unitCost: 85 },
  { facility: 'NORTE', med: 'MET850', lot: 'MET-2406-N', expiresIn: 380, received: 300, unitCost: 95 },
  { facility: 'NORTE', med: 'LOS50', lot: 'LOS-2408-N', expiresIn: 600, received: 100, unitCost: 145 },
  { facility: 'NORTE', med: 'OME20', lot: 'OME-2405-N', expiresIn: 450, received: 100, unitCost: 110 }
]

/**
 * Lotes por sede con kárdex: recepción, dispensaciones FEFO (lote de vencimiento más próximo con existencia)
 * referenciadas a la prescripción, y ajuste por inventario físico. El saldo final queda en inventory_items.
 */
export async function seedPharmacyStock(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  type Movement = { key: string; type: 'receipt' | 'dispense' | 'adjustment'; quantity: number; at: Date; by: string; reason: string | null; reference: string | null }
  const plan = LOTS.map(lot => ({
    ...lot,
    balance: lot.received,
    movements: [{ key: 'receipt', type: 'receipt', quantity: lot.received, at: at(-90, '09:00'), by: state.users.pharmacist, reason: `Recepción de pedido — lote ${lot.lot}`, reference: null }] as Movement[]
  }))

  for (const event of [...state.dispenses].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const lot = plan
      .filter(item => item.facility === event.facility && item.med === event.medicationCode && item.balance >= event.quantity && day(item.expiresIn) > event.at.toISOString().slice(0, 10))
      .sort((a, b) => a.expiresIn - b.expiresIn)[0]
    if (!lot) throw new Error(`Insufficient stock for ${event.medicationCode} at ${event.facility}`)
    lot.balance -= event.quantity
    lot.movements.push({ key: `dispense:${event.prescriptionId}`, type: 'dispense', quantity: -event.quantity, at: event.at, by: event.by, reason: null, reference: event.prescriptionId })
  }
  for (const lot of plan) {
    if (lot.adjustment) {
      lot.balance += lot.adjustment.quantity
      lot.movements.push({ key: 'adjustment', type: 'adjustment', quantity: lot.adjustment.quantity, at: at(-7, '17:30'), by: state.users.pharmacist, reason: lot.adjustment.reason, reference: null })
    }
  }

  for (const lot of plan) {
    const facilityId = state.facilities[lot.facility]
    const medicationId = state.medications[lot.med].id
    const { row, created } = await ctx.ensure('inventory_items', { tenant_id: tenantId, facility_id: facilityId, medication_id: medicationId, lot_number: lot.lot }, () => ({
      id: ctx.uid(`inventory:${lot.facility}:${lot.lot}`),
      expires_on: day(lot.expiresIn),
      quantity_on_hand: lot.balance,
      unit_cost: lot.unitCost,
      created_at: at(-90, '09:00')
    }))
    if (!created) continue
    let running = 0
    for (const movement of lot.movements.sort((a, b) => a.at.getTime() - b.at.getTime())) {
      running += movement.quantity
      await ctx.ensureById('stock_movements', `${lot.facility}:${lot.lot}:${movement.key}`, () => ({
        tenant_id: tenantId,
        facility_id: facilityId,
        inventory_item_id: row.id,
        movement_type: movement.type,
        quantity: movement.quantity,
        balance_after: running,
        performed_by: movement.by,
        reason: movement.reason,
        reference_id: movement.reference,
        created_at: movement.at
      }))
    }
  }
}

// ── Facturación ────────────────────────────────────────────────────────────────

interface LineSeed {
  code: string
  description: string
  quantity: number
  unitPrice: number
  discount?: number
  taxRate?: number
}

const tariffLine = (key: keyof typeof TARIFFS, quantity = 1, discount = 0, taxRate = 0): LineSeed => ({
  code: TARIFFS[key].code,
  description: TARIFFS[key].description,
  quantity,
  unitPrice: TARIFFS[key].price,
  discount,
  taxRate
})

const nextNumber = async (ctx: SeedContext, tenantId: string, scope: string, prefix: string) =>
  `${prefix}-${CURRENT_YEAR}-${String(await ctx.nextSequence(tenantId, scope, CURRENT_YEAR)).padStart(6, '0')}`

/** Factura calculada con money.util (mismo redondeo por centavos que InvoiceService). */
async function invoice(
  ctx: SeedContext,
  state: SeedState,
  spec: { key: string; patient: PatientKey; facility: FacilityKey; appointmentKey?: string; withCoverage: boolean; lines: LineSeed[]; status: 'draft' | 'issued' | 'void'; issuedAt?: Date; dueDate?: string; notes?: string; void?: { at: Date; reason: string } }
): Promise<{ id: string; created: boolean }> {
  const computed = spec.lines.map(line => computeLine({ serviceCode: line.code, description: line.description, quantity: line.quantity, unitPrice: line.unitPrice, discount: line.discount ?? 0, taxRate: line.taxRate ?? 0 }))
  const totals = sumTotals(computed)
  const numbered = spec.status !== 'draft'
  const { row, created } = await ctx.ensureById('invoices', spec.key, async () => ({
    tenant_id: state.tenantId,
    facility_id: state.facilities[spec.facility],
    patient_id: state.patients[spec.patient].id,
    number: numbered ? await nextNumber(ctx, state.tenantId, 'invoice', 'FAC') : null,
    status: spec.status,
    currency: 'COP',
    subtotal: totals.subtotal,
    discount_total: totals.discountTotal,
    tax_total: totals.taxTotal,
    total: totals.total,
    amount_paid: 0,
    balance: spec.status === 'issued' ? totals.total : 0,
    appointment_id: spec.appointmentKey ? state.appointments[spec.appointmentKey] : null,
    insurance_coverage_id: spec.withCoverage ? state.coverages[spec.patient] : null,
    notes: spec.notes ?? null,
    issued_at: numbered ? spec.issuedAt : null,
    due_date: numbered ? (spec.dueDate ?? day(30, spec.issuedAt.toISOString().slice(0, 10))) : null,
    voided_at: spec.void?.at ?? null,
    voided_by: spec.void ? state.users.billing : null,
    void_reason: spec.void?.reason ?? null,
    created_by: state.users.billing,
    created_at: spec.issuedAt ?? at(-5, '10:00')
  }))
  const lines: Array<{ id: string; total: number }> = []
  for (const [index, line] of spec.lines.entries()) {
    const { row: lineRow } = await ctx.ensureById('invoice_lines', `${spec.key}:${index + 1}`, () => ({
      tenant_id: state.tenantId,
      invoice_id: row.id,
      position: index + 1,
      service_code: line.code,
      description: line.description,
      quantity: line.quantity,
      unit_price: line.unitPrice,
      discount: fromCents(computed[index].discountCents),
      tax_rate: line.taxRate ?? 0,
      tax_amount: fromCents(computed[index].taxCents),
      total: fromCents(computed[index].totalCents)
    }))
    lines.push({ id: lineRow.id, total: Number(lineRow.total) })
  }
  state.invoices[spec.key] = { id: row.id, number: row.number, total: Number(row.total), balance: Number(row.balance), patientKey: spec.patient, lines }
  return { id: row.id, created }
}

/**
 * Pago como PaymentService.register: aprobado → recibo REC-<año>-<6 dígitos> y actualización de saldo/estado;
 * rechazado (pasarela del portal) → sin recibo ni efecto sobre la factura.
 */
async function payment(
  ctx: SeedContext,
  state: SeedState,
  spec: { key: string; invoiceKey: string; amount: number; method: string; channel: 'front_desk' | 'portal'; receivedBy?: string; at: Date; reference?: string; rejected?: string }
): Promise<string> {
  const invoiceRef = state.invoices[spec.invoiceKey]
  const { row, created } = await ctx.ensureById('payments', spec.key, async () => ({
    tenant_id: state.tenantId,
    invoice_id: invoiceRef.id,
    patient_id: state.patients[invoiceRef.patientKey].id,
    receipt_number: spec.rejected ? null : await nextNumber(ctx, state.tenantId, 'payment', 'REC'),
    amount: spec.amount,
    currency: 'COP',
    method: spec.method,
    status: spec.rejected ? 'rejected' : 'approved',
    channel: spec.channel,
    reference: spec.reference ?? null,
    failure_reason: spec.rejected ?? null,
    paid_at: spec.rejected ? null : spec.at,
    received_by: spec.receivedBy ? state.users[spec.receivedBy] : null,
    created_at: spec.at
  }))
  if (created && !spec.rejected) {
    const [current] = await ctx.query('SELECT "amount_paid", "balance" FROM "invoices" WHERE "id" = $1', [invoiceRef.id])
    const balanceCents = toCents(Number(current.balance)) - toCents(spec.amount)
    if (balanceCents < 0) throw new Error(`Payment ${spec.key} exceeds the invoice balance`)
    await ctx.query('UPDATE "invoices" SET "amount_paid" = $1, "balance" = $2, "status" = $3, "paid_at" = $4, "updated_at" = now() WHERE "id" = $5', [
      fromCents(toCents(Number(current.amount_paid)) + toCents(spec.amount)),
      fromCents(balanceCents),
      balanceCents === 0 ? 'paid' : 'partially_paid',
      balanceCents === 0 ? spec.at : null,
      invoiceRef.id
    ])
    invoiceRef.balance = fromCents(balanceCents)
  }
  return row.id
}

/** Facturas y pagos se registran en orden cronológico para que los consecutivos FAC/REC sigan las fechas. */
export async function seedBilling(ctx: SeedContext, state: SeedState): Promise<void> {
  const opened = async (key: string) => new Date((await ctx.query('SELECT "opened_at" FROM "encounters" WHERE "id" = $1', [state.encounters[key]]))[0].opened_at)
  const [e1, e2, e3] = await Promise.all([opened('E1'), opened('E2'), opened('E3')])
  const issuedP6 = at(-12, '23:59')

  type InvoiceSpec = Parameters<typeof invoice>[2]
  const invoices: InvoiceSpec[] = [
    {
      key: 'INV4', patient: 'p3', facility: 'PRINCIPAL', withCoverage: true, status: 'issued', issuedAt: at(-57, '09:00'), dueDate: day(-27),
      lines: [tariffLine('ESTANCIA', 4), { code: '19935874-01', description: 'Ceftriaxona 1 g polvo para inyección (CUM)', quantity: 5, unitPrice: 18000 }, { code: '20034558-02', description: 'Enoxaparina 40 mg/0,4 mL jeringa prellenada (CUM)', quantity: 4, unitPrice: 21000 }],
      notes: 'Estancia por exacerbación de EPOC — autorización ECS-AUT-551908'
    },
    { key: 'INV3', patient: 'p3', facility: 'PRINCIPAL', appointmentKey: 'A3', withCoverage: true, lines: [tariffLine('CONSULTA_MI'), tariffLine('RX_TORAX')], status: 'issued', issuedAt: addMinutes(e3, 3 * 24 * 60), dueDate: day(90, e3.toISOString().slice(0, 10)) },
    { key: 'INV1', patient: 'p1', facility: 'PRINCIPAL', appointmentKey: 'A1', withCoverage: true, lines: [tariffLine('CONSULTA_MG'), tariffLine('GLUCOSA'), tariffLine('CREATININA')], status: 'issued', issuedAt: addMinutes(e1, 60) },
    {
      key: 'INV7', patient: 'p2', facility: 'PRINCIPAL', withCoverage: true, lines: [tariffLine('CONTROL_MG')], status: 'void', issuedAt: addMinutes(e2, 45),
      void: { at: addMinutes(e2, 48), reason: 'Factura duplicada por doble clic al emitir; se reemplaza por la factura de la misma atención' }
    },
    { key: 'INV2', patient: 'p2', facility: 'PRINCIPAL', appointmentKey: 'A2', withCoverage: true, lines: [tariffLine('CONTROL_MG'), tariffLine('HEMOGRAMA')], status: 'issued', issuedAt: addMinutes(e2, 50) },
    {
      key: 'INV5', patient: 'p6', facility: 'PRINCIPAL', withCoverage: false, status: 'issued', issuedAt: issuedP6,
      lines: [tariffLine('URGENCIAS'), { code: '873205', description: 'Radiografía de antebrazo (AP y lateral)', quantity: 1, unitPrice: 62000 }, tariffLine('REDUCCION', 1, 40000), tariffLine('YESO', 1, 0, 19)],
      notes: 'Paciente particular. Descuento por pronto pago autorizado por gerencia.'
    },
    { key: 'INV6', patient: 'p5', facility: 'PRINCIPAL', appointmentKey: 'A5', withCoverage: true, lines: [tariffLine('CONSULTA_MG')], status: 'draft', notes: 'Pendiente de verificar derechos del beneficiario' }
  ]
  const time = (date?: Date) => date?.getTime() ?? Number.MAX_SAFE_INTEGER
  for (const spec of invoices.sort((a, b) => time(a.issuedAt) - time(b.issuedAt))) await invoice(ctx, state, spec)

  type PaymentSpec = Parameters<typeof payment>[2]
  const payments: PaymentSpec[] = [
    { key: 'INV1:cuota', invoiceKey: 'INV1', amount: 15000, method: 'cash', channel: 'front_desk', receivedBy: 'cashier', at: addMinutes(e1, 65), reference: 'Cuota moderadora categoría B' },
    { key: 'INV1:eps', invoiceKey: 'INV1', amount: 58000, method: 'insurance', channel: 'front_desk', receivedBy: 'billing', at: at(-2, '15:00'), reference: 'Giro directo EPS Bienestar Andino — lote 2026-118' },
    { key: 'INV2:pse-rechazado', invoiceKey: 'INV2', amount: 15000, method: 'pse', channel: 'portal', at: addMinutes(e2, 180), reference: 'PSE-8812731', rejected: 'Transacción rechazada por la entidad financiera: fondos insuficientes' },
    { key: 'INV2:tarjeta', invoiceKey: 'INV2', amount: 15000, method: 'card', channel: 'portal', at: addMinutes(e2, 200), reference: 'TX-CARD-4410923' },
    { key: 'INV5:anticipo', invoiceKey: 'INV5', amount: 200000, method: 'cash', channel: 'front_desk', receivedBy: 'cashier', at: addMinutes(issuedP6, 5), reference: 'Anticipo en caja de urgencias' }
  ]
  for (const spec of payments.sort((a, b) => a.at.getTime() - b.at.getTime())) await payment(ctx, state, spec)
}

// ── Autorizaciones ─────────────────────────────────────────────────────────────

/** Quien radica una autorización no puede decidirla; facturación no participa (bill_vs_authorize). */
export async function seedAuthorizations(ctx: SeedContext, state: SeedState): Promise<void> {
  const e3 = (await ctx.query('SELECT "opened_at" FROM "encounters" WHERE "id" = $1', [state.encounters.E3]))[0].opened_at as Date
  const e3Date = new Date(e3).toISOString().slice(0, 10)
  const list = [
    { key: 'SA1', patient: 'p3' as PatientKey, order: 'IMG-P3-RXT', type: 'imaging', code: '871121', name: 'Radiografía de tórax (PA y lateral)', justification: 'EPOC con exacerbación reciente; descartar neumonía.', status: 'approved', channel: 'staff', requestedBy: 'admissions', createdAt: addMinutes(new Date(e3), 35), review: { by: 'authorizations', at: addMinutes(new Date(e3), 24 * 60), code: 'ECS-AUT-554120', quantity: 1, from: day(1, e3Date), to: day(31, e3Date), notes: 'Aprobada según convenio vigente.' } },
    { key: 'SA2', patient: 'p7' as PatientKey, type: 'hospitalization', code: 'S12101', name: 'Internación general adultos', quantity: 7, justification: 'Neumonía adquirida en la comunidad CURB-65 2 con hipoxemia.', status: 'approved', channel: 'staff', requestedBy: 'admissions', createdAt: at(-3, '13:05'), review: { by: 'authorizations', at: at(-3, '16:30'), code: 'ECS-AUT-560311', quantity: 5, from: day(-3), to: day(2), notes: 'Se autorizan 5 días; solicitar prórroga con evolución.' } },
    { key: 'SA3', patient: 'p1' as PatientKey, type: 'procedure', code: '895100', name: 'Electrocardiograma de ritmo o de superficie', justification: 'Solicitud del paciente desde el portal para el ECG ordenado en consulta.', status: 'in_review', channel: 'portal', requestedBy: 'portal:p1', createdAt: at(-4, '20:15') },
    { key: 'SA4', patient: 'p2' as PatientKey, type: 'consultation', code: '890244', name: 'Consulta de primera vez por especialista en endocrinología', justification: 'DM2 con control subóptimo.', status: 'rejected', channel: 'staff', requestedBy: 'admissions', createdAt: at(-9, '10:00'), review: { by: 'authorizations', at: at(-8, '11:30'), notes: 'Rechazada por la EPS: requiere remisión enviada desde medicina interna de la red primaria.' } },
    { key: 'SA5', patient: 'p4' as PatientKey, type: 'laboratory', code: '903841', name: 'Glucosa en suero', justification: 'Tamizaje de diabetes gestacional.', status: 'cancelled', channel: 'staff', requestedBy: 'admissions', createdAt: at(-9, '09:00'), cancel: { at: at(-9, '09:30'), reason: 'El plan prepagado no requiere autorización para laboratorio básico' } },
    { key: 'SA6', patient: 'p2' as PatientKey, type: 'procedure', code: '869101', name: 'Desbridamiento de callosidad plantar', justification: 'Callosidad plantar en paciente diabética; prevención de úlcera.', status: 'requested', channel: 'staff', requestedBy: 'admissions', createdAt: at(-1, '11:00') }
  ]
  for (const item of list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const requestedBy = item.requestedBy.startsWith('portal:') ? state.patients[item.requestedBy.slice(7) as PatientKey].userId : state.users[item.requestedBy]
    const review = (item as { review?: { by: string; at: Date; code?: string; quantity?: number; from?: string; to?: string; notes: string } }).review
    if (review && state.users[review.by] === requestedBy) throw new Error('Separation of duties: the requester cannot decide the authorization')
    const cancel = (item as { cancel?: { at: Date; reason: string } }).cancel
    await ctx.ensureById('service_authorizations', item.key, async () => ({
      tenant_id: state.tenantId,
      request_number: await nextNumber(ctx, state.tenantId, 'authorization', 'AUT'),
      patient_id: state.patients[item.patient].id,
      insurance_coverage_id: state.coverages[item.patient] ?? null,
      order_id: (item as { order?: string }).order ? state.orders[(item as { order?: string }).order] : null,
      service_type: item.type,
      service_code: item.code,
      service_name: item.name,
      quantity: (item as { quantity?: number }).quantity ?? 1,
      justification: item.justification,
      status: item.status,
      channel: item.channel,
      requested_by: requestedBy,
      reviewed_by: review ? state.users[review.by] : null,
      reviewed_at: review?.at ?? null,
      authorization_code: review?.code ?? null,
      approved_quantity: review?.quantity ?? null,
      valid_from: review?.from ?? null,
      valid_to: review?.to ?? null,
      decision_notes: review?.notes ?? null,
      cancelled_at: cancel?.at ?? null,
      cancel_reason: cancel?.reason ?? null,
      created_at: item.createdAt
    }))
  }
}

// ── Radicación y glosas ────────────────────────────────────────────────────────

/** Radicación ante la EPS (RAD-<año>-<6 dígitos>), glosas con historial y respuesta por alguien distinto a quien facturó. */
export async function seedClaims(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  const claimsAuditor = state.users.claims
  const billingRule = SEPARATION_OF_DUTIES_RULES.find(rule => rule.code === 'bill_vs_respond_glosas')
  if (claimsAuditor === state.users.billing) throw new Error(billingRule.reason)

  const filingDate = day(-25)
  const inv3 = state.invoices.INV3
  const inv4 = state.invoices.INV4
  const filing = await ctx.ensureById('claim_filings', 'RAD-CS-1', async () => ({
    tenant_id: tenantId,
    payer_id: state.payers['EPS-CS'],
    number: await nextNumber(ctx, tenantId, 'claim_filing', 'RAD'),
    status: 'glosada',
    total_amount: fromCents(toCents(inv3.total) + toCents(inv4.total)),
    filing_date: filingDate,
    payer_filing_number: `ECS-${CURRENT_YEAR}-118842`,
    glosa_deadline: addBusinessDays(filingDate, 20),
    notes: 'Radicación electrónica con RIPS y soportes completos.',
    audit_started_at: at(-20, '09:00'),
    filed_by: claimsAuditor,
    created_by: claimsAuditor,
    created_at: at(-26, '15:00')
  }))
  const filingInvoices: Record<string, string> = {}
  for (const key of ['INV3', 'INV4']) {
    const invoiceRef = state.invoices[key]
    const { row } = await ctx.ensure('claim_filing_invoices', { filing_id: filing.row.id, invoice_id: invoiceRef.id }, () => ({
      id: ctx.uid(`claim_filing_invoices:RAD-CS-1:${key}`),
      tenant_id: tenantId,
      invoice_number: invoiceRef.number,
      amount: invoiceRef.total,
      active: true
    }))
    filingInvoices[key] = row.id
  }

  const notified = day(-8)
  const glosas = [
    {
      key: 'G1', invoice: 'INV3', line: 1, concept: 2, specific: '201', amount: 13600, observation: 'El valor de la radiografía de tórax supera la tarifa pactada (ISS 2001 + 30 %).',
      status: 'respondida', response: { code: '997', accepted: 3600, rejected: 10000, justification: 'Se acepta la diferencia por redondeo del manual; el valor restante corresponde a la tarifa pactada del anexo 2 del convenio.', supports: 'Anexo tarifario 2 del convenio, folios 12 a 14', at: at(-3, '10:00') }
    },
    { key: 'G2', invoice: 'INV4', line: 1, concept: 6, specific: '601', amount: 90000, observation: 'No se evidencia en la epicrisis la pertinencia del antibiótico durante 5 días.', status: 'abierta' }
  ]
  for (const glosa of glosas) {
    const invoiceRef = state.invoices[glosa.invoice]
    const response = glosa.response
    const created = await ctx.ensureById('claim_glosas', glosa.key, () => ({
      tenant_id: tenantId,
      filing_id: filing.row.id,
      filing_invoice_id: filingInvoices[glosa.invoice],
      invoice_id: invoiceRef.id,
      invoice_line_id: invoiceRef.lines[glosa.line].id,
      concept_code: glosa.concept,
      specific_code: glosa.specific,
      amount: glosa.amount,
      payer_observation: glosa.observation,
      status: glosa.status,
      notified_at: notified,
      response_deadline: addBusinessDays(notified, 15),
      extemporaneous: false,
      response_code: response?.code ?? null,
      accepted_amount: response?.accepted ?? null,
      rejected_amount: response?.rejected ?? null,
      response_justification: response?.justification ?? null,
      response_supports: response?.supports ?? null,
      responded_at: response?.at ?? null,
      responded_by: response ? claimsAuditor : null,
      created_by: claimsAuditor,
      created_at: at(-8, '14:00')
    }))
    await ctx.ensureById('claim_glosa_events', `${glosa.key}:created`, () => ({
      tenant_id: tenantId,
      glosa_id: created.row.id,
      event_type: 'created',
      from_status: null,
      to_status: 'abierta',
      amount: glosa.amount,
      notes: glosa.observation,
      data: { conceptCode: glosa.concept, specificCode: glosa.specific },
      actor_id: claimsAuditor,
      created_at: at(-8, '14:00')
    }))
    if (response) {
      await ctx.ensureById('claim_glosa_events', `${glosa.key}:responded`, () => ({
        tenant_id: tenantId,
        glosa_id: created.row.id,
        event_type: 'responded',
        from_status: 'abierta',
        to_status: 'respondida',
        amount: response.accepted,
        notes: response.justification,
        data: { responseCode: response.code, acceptedAmount: response.accepted, rejectedAmount: response.rejected },
        actor_id: claimsAuditor,
        created_at: response.at
      }))
    }
  }

  // Segunda radicación en preparación (sin fechas ante el pagador).
  const prepared = await ctx.ensureById('claim_filings', 'RAD-BA-1', async () => ({
    tenant_id: tenantId,
    payer_id: state.payers['EPS-BA'],
    number: await nextNumber(ctx, tenantId, 'claim_filing', 'RAD'),
    status: 'preparada',
    total_amount: state.invoices.INV2.total,
    notes: 'Pendiente adjuntar RIPS del mes.',
    created_by: claimsAuditor,
    created_at: at(-1, '16:00')
  }))
  await ctx.ensure('claim_filing_invoices', { filing_id: prepared.row.id, invoice_id: state.invoices.INV2.id }, () => ({
    id: ctx.uid('claim_filing_invoices:RAD-BA-1:INV2'),
    tenant_id: tenantId,
    invoice_number: state.invoices.INV2.number,
    amount: state.invoices.INV2.total,
    active: true
  }))
}

// ── Cartera ────────────────────────────────────────────────────────────────────

/** Acuerdo de pago (AP-<año>-<6 dígitos>) con cuotas, una ya pagada con recibo, y gestiones de cobro inmutables. */
export async function seedReceivables(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  const inv5 = state.invoices.INV5
  const [current] = await ctx.query('SELECT "balance" FROM "invoices" WHERE "id" = $1', [inv5.id])
  const agreementExists = (await ctx.query('SELECT 1 FROM "payment_agreements" WHERE "id" = $1', [ctx.uid('payment_agreements:AP-P6')])).length > 0
  // El saldo al acordar es el de la factura antes de pagar la primera cuota.
  const balanceAtAgreement = agreementExists ? null : Number(current.balance)
  const agreement = await ctx.ensureById('payment_agreements', 'AP-P6', async () => ({
    tenant_id: tenantId,
    number: `AP-${CURRENT_YEAR}-${String(await ctx.nextSequence(tenantId, 'payment_agreement', CURRENT_YEAR)).padStart(6, '0')}`,
    debtor_type: 'patient',
    patient_id: state.patients.p6.id,
    status: 'active',
    total_amount: balanceAtAgreement,
    installments_count: 3,
    frequency: 'monthly',
    first_due_date: day(-1),
    notes: 'Acuerdo firmado en caja; el paciente se compromete a pagar por transferencia.',
    created_by: state.users.receivables,
    created_at: at(-11, '10:00')
  }))
  await ctx.ensureById('payment_agreement_invoices', 'AP-P6:INV5', () => ({
    tenant_id: tenantId,
    agreement_id: agreement.row.id,
    invoice_id: inv5.id,
    balance_at_agreement: Number(agreement.row.total_amount)
  }))
  const totalCents = toCents(Number(agreement.row.total_amount))
  const baseCents = Math.floor(totalCents / 3)
  for (let number = 1; number <= 3; number++) {
    const amount = fromCents(number === 3 ? totalCents - baseCents * 2 : baseCents)
    const paid = number === 1
    const paymentId = paid
      ? await payment(ctx, state, { key: 'INV5:cuota1', invoiceKey: 'INV5', amount, method: 'transfer', channel: 'front_desk', receivedBy: 'cashier', at: at(-1, '11:20'), reference: 'Transferencia Bancolombia 77381920 — cuota 1 de 3' })
      : null
    await ctx.ensure('payment_agreement_installments', { agreement_id: agreement.row.id, number }, () => ({
      id: ctx.uid(`payment_agreement_installments:AP-P6:${number}`),
      tenant_id: tenantId,
      due_date: day(-1 + 30 * (number - 1)),
      amount,
      status: paid ? 'paid' : 'pending',
      payment_id: paymentId,
      paid_at: paid ? at(-1, '11:20') : null,
      paid_marked_by: paid ? state.users.receivables : null
    }))
  }

  const actions = [
    { key: 'CA-P6-1', debtor: 'patient', patient: 'p6' as PatientKey, invoice: 'INV5', type: 'call', result: 'agreement_proposed', notes: 'Se contacta al paciente por saldo de urgencias; propone pagar en 3 cuotas mensuales.', contact: 'Luis Fernando Cárdenas Ortiz', at: at(-11, '09:30'), next: day(-1) },
    { key: 'CA-P6-2', debtor: 'patient', patient: 'p6' as PatientKey, invoice: 'INV5', withAgreement: true, type: 'call', result: 'payment_promise', notes: 'Recordatorio de la primera cuota del acuerdo; el paciente confirma transferencia para hoy.', contact: 'Luis Fernando Cárdenas Ortiz', at: at(-1, '09:00'), next: day(29) },
    { key: 'CA-CS-1', debtor: 'payer', payer: 'EPS-CS', invoice: 'INV4', type: 'email', result: 'contacted', notes: 'Se envía estado de cuenta con la factura de estancia vencida; la EPS informa que está en auditoría.', contact: 'Coordinación de cuentas médicas EPS Comunitaria del Sur', at: at(-5, '10:00'), next: day(5) },
    { key: 'CA-CS-2', debtor: 'payer', payer: 'EPS-CS', invoice: 'INV4', type: 'call', result: 'payment_promise', notes: 'La EPS se compromete a girar el valor no glosado en el próximo ciclo de pagos.', contact: 'Analista de pagos EPS Comunitaria del Sur', at: at(-2, '15:30'), next: day(12) }
  ]
  for (const action of actions) {
    await ctx.ensureById('collection_actions', action.key, () => ({
      tenant_id: tenantId,
      debtor_type: action.debtor,
      payer_id: action.debtor === 'payer' ? state.payers[action.payer] : null,
      patient_id: action.debtor === 'patient' ? state.patients[action.patient].id : null,
      invoice_id: state.invoices[action.invoice].id,
      // FK a payment_agreements: solo la gestión posterior al acuerdo de pago lo referencia.
      agreement_id: (action as { withAgreement?: boolean }).withAgreement ? agreement.row.id : null,
      type: action.type,
      result: action.result,
      notes: action.notes,
      contact_name: action.contact,
      performed_at: action.at,
      next_contact_date: action.next,
      responsible_user_id: state.users.receivables,
      created_by: state.users.receivables,
      created_at: action.at
    }))
  }
}
