import { createHash, randomBytes } from 'crypto'
import { PQRS_RESPONSE_BUSINESS_DAYS } from 'src/pqrs/constants/pqrs.constants'
import { PatientKey } from '../data/people'
import { Clinic } from '../lib/clinical-helpers'
import { SeedContext } from '../lib/seed-context'
import { SeedState } from '../lib/state'
import { CURRENT_YEAR, addBusinessDays, addMinutes, at } from '../lib/time'

/** PQRS con radicado PQRS-<año>-<6 dígitos>, vencimiento a 15 días hábiles y conversación inmutable. */
export async function seedPqrs(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  const list = [
    {
      key: 'Q1', patient: 'p7' as PatientKey, facility: 'PRINCIPAL', type: 'queja', channel: 'presencial', subject: 'Demora en la atención de urgencias',
      description: 'Mi madre llegó en ambulancia con dificultad respiratoria y esperó cerca de 25 minutos en la sala sin que le explicaran nada. Solicito que se revise el proceso de información a los familiares.',
      status: 'respondida', priority: 'alta', createdBy: 'siau', createdAt: at(-2, '11:00'), assigned: 'siau',
      response: { text: 'Lamentamos la experiencia. La paciente fue clasificada como triage II y atendida dentro del tiempo objetivo (23 minutos). Reforzamos con el equipo de urgencias el protocolo de información a acompañantes cada 15 minutos.', at: at(-1, '16:00') },
      messages: [
        { by: 'siau', type: 'staff', text: 'Recibimos su queja y fue remitida a la coordinación de urgencias para su revisión.', at: at(-2, '11:30') },
        { by: 'patient', type: 'patient', text: 'Gracias. Quedo atenta a la respuesta formal.', at: at(-2, '18:10') }
      ]
    },
    {
      key: 'Q2', patient: 'p1' as PatientKey, facility: 'PRINCIPAL', type: 'felicitacion', channel: 'portal', subject: 'Excelente atención en consulta externa',
      description: 'Quiero felicitar al Dr. Juan Pablo Moreno y a la enfermera Andrea Ruiz por la amabilidad y claridad en las recomendaciones.',
      status: 'cerrada', priority: 'normal', createdBy: 'patient', createdAt: at(-15, '19:30'), assigned: 'siau',
      response: { text: 'Gracias por su mensaje. Lo compartimos con los profesionales y con la coordinación de consulta externa.', at: at(-14, '09:00') },
      closedAt: at(-13, '10:00'), rating: 5, comment: 'Respuesta rápida y cordial.',
      messages: []
    },
    {
      key: 'Q3', patient: 'p2' as PatientKey, facility: null, type: 'peticion', channel: 'portal', subject: 'Solicitud de copia de la historia clínica',
      description: 'Solicito copia de mi historia clínica de los últimos dos años para trámite ante mi EPS.',
      status: 'radicada', priority: 'normal', createdBy: 'patient', createdAt: at(-1, '21:00'), messages: []
    },
    {
      key: 'Q4', patient: 'p3' as PatientKey, facility: 'PRINCIPAL', type: 'reclamo', channel: 'telefono', subject: 'Cobro de cuota moderadora no aplicable',
      description: 'Me cobraron cuota moderadora en la consulta de medicina interna, pero pertenezco al régimen subsidiado nivel 1 y estoy exento.',
      status: 'en_tramite', priority: 'alta', createdBy: 'siau', createdAt: at(-6, '10:15'), assigned: 'siau',
      messages: [{ by: 'siau', type: 'staff', text: 'Se solicitó a facturación verificar la categoría del afiliado y el soporte del cobro.', at: at(-5, '09:00') }]
    },
    {
      key: 'Q5', patient: 'p4' as PatientKey, facility: 'NORTE', type: 'sugerencia', channel: 'email', subject: 'Sala de lactancia en la sede norte',
      description: 'Sugiero habilitar una sala de lactancia en la sede norte.',
      status: 'anulada', priority: 'normal', createdBy: 'siau', createdAt: at(-20, '08:00'), messages: []
    }
  ]
  for (const item of list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const patientUser = state.patients[item.patient].userId
    const author = (by: string) => (by === 'patient' ? patientUser : state.users[by])
    const dateOnly = item.createdAt.toISOString().slice(0, 10)
    const { row } = await ctx.ensureById('pqrs_requests', item.key, async () => ({
      tenant_id: tenantId,
      facility_id: item.facility ? state.facilities[item.facility as 'PRINCIPAL' | 'NORTE'] : null,
      patient_id: state.patients[item.patient].id,
      filed_number: `PQRS-${CURRENT_YEAR}-${String(await ctx.nextSequence(tenantId, 'pqrs', CURRENT_YEAR)).padStart(6, '0')}`,
      type: item.type,
      channel: item.channel,
      subject: item.subject,
      description: item.description,
      status: item.status,
      priority: item.priority,
      due_date: addBusinessDays(dateOnly, PQRS_RESPONSE_BUSINESS_DAYS[item.type as keyof typeof PQRS_RESPONSE_BUSINESS_DAYS]),
      assigned_to: item.assigned ? state.users[item.assigned] : null,
      response: item.response?.text ?? null,
      responded_at: item.response?.at ?? null,
      responded_by: item.response ? state.users.siau : null,
      closed_at: item.closedAt ?? null,
      satisfaction_rating: item.rating ?? null,
      satisfaction_comment: item.comment ?? null,
      created_by: author(item.createdBy),
      created_at: item.createdAt
    }))
    for (const [index, message] of item.messages.entries()) {
      await ctx.ensureById('pqrs_messages', `${item.key}:${index + 1}`, () => ({
        tenant_id: tenantId,
        pqrs_id: row.id,
        author_user_id: author(message.by),
        author_type: message.type,
        message: message.text,
        created_at: message.at
      }))
    }
  }
}

export async function seedEngagementNotifications(ctx: SeedContext, state: SeedState): Promise<void> {
  const clinic = new Clinic(ctx, state)
  const p = state.patients
  const inv1 = state.invoices.INV1
  await clinic.notify('billing-INV1', {
    recipient: p.p1.userId, patient: 'p1', type: 'billing', title: 'Nueva factura emitida',
    body: `Se emitió la factura ${inv1.number} por ${inv1.total.toLocaleString('es-CO')} COP.`, link: `/portal/billing/invoices/${inv1.id}`,
    resourceType: 'invoice', resourceId: inv1.id, createdAt: at(-19, '08:05'), read: true
  })
  await clinic.notify('payment-INV2', {
    recipient: p.p2.userId, patient: 'p2', type: 'payment', title: 'Pago recibido',
    body: `Registramos tu pago de 15.000 COP a la factura ${state.invoices.INV2.number}.`, link: `/portal/billing/invoices/${state.invoices.INV2.id}`,
    resourceType: 'invoice', resourceId: state.invoices.INV2.id, createdAt: at(-14, '11:00')
  })
  await clinic.notify('authorization-SA1', {
    recipient: p.p3.userId, patient: 'p3', type: 'authorization', title: 'Autorización aprobada',
    body: 'Tu EPS aprobó la radiografía de tórax (código ECS-AUT-554120).', link: '/portal/authorizations', createdAt: at(-28, '10:00'), read: true
  })
  await clinic.notify('pqrs-Q1', {
    recipient: p.p7.userId, patient: 'p7', type: 'pqrs', title: 'Tu PQRS fue respondida',
    body: 'Respondimos tu queja sobre la atención en urgencias. Puedes consultarla en el portal.', link: '/portal/pqrs', createdAt: at(-1, '16:05')
  })
  await clinic.notify('general-welcome', {
    recipient: p.p4.userId, patient: 'p4', type: 'general', priority: 'low', title: 'Bienvenida al portal',
    body: 'Ya puedes agendar citas, ver resultados y pagar facturas desde el portal del paciente.', createdAt: at(-120, '09:00'), read: true
  })
  // Sin archivo adjunto: aviso informativo de documento sin enlace a un binario.
  await clinic.notify('document-reminder', {
    recipient: p.p2.userId, patient: 'p2', type: 'document', priority: 'low', title: 'Actualiza tu documento de identidad',
    body: 'Recuerda cargar una copia legible de tu documento de identidad antes de tu próxima cita.', createdAt: at(-3, '08:00')
  })
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

/**
 * Bitácora de auditoría (append-only, encadenada por hash mediante trigger) y eventos de seguridad.
 * Se registran las acciones que la API habría auditado al crear estos datos.
 */
export async function seedAuditTrail(ctx: SeedContext, state: SeedState): Promise<void> {
  const tenantId = state.tenantId
  const principal = state.facilities.PRINCIPAL
  const entries = [
    { key: 'tenant', actor: state.platformUserId, facility: null, action: 'CREATE', type: 'tenant', id: tenantId, at: at(-400, '08:00'), after: { slug: 'clinica-san-rafael' } },
    { key: 'admin', actor: state.platformUserId, facility: null, action: 'UPDATE', type: 'membership', id: state.memberships.admin, at: at(-400, '08:05'), after: { tenantAdminGranted: true } },
    { key: 'encounter-E1', actor: state.users.physician1, facility: principal, action: 'STATE_CHANGE', type: 'encounter', id: state.encounters.E1, at: at(-20, '07:30'), before: { status: 'open' }, after: { status: 'closed' } },
    { key: 'invoice-INV1', actor: state.users.billing, facility: principal, action: 'STATE_CHANGE', type: 'invoice', id: state.invoices.INV1.id, at: at(-19, '08:00'), after: { status: 'issued', number: state.invoices.INV1.number } },
    { key: 'invoice-INV7', actor: state.users.billing, facility: principal, action: 'STATE_CHANGE', type: 'invoice', id: state.invoices.INV7.id, at: at(-14, '08:10'), before: { status: 'issued' }, after: { status: 'void' } },
    { key: 'admission-P7', actor: state.users.physician2, facility: principal, action: 'CREATE', type: 'admission', id: state.admissions['ADM-P7'], at: at(-3, '13:00'), after: { status: 'active' } },
    { key: 'read-P7', actor: state.users.quality, facility: principal, action: 'READ', type: 'patient', id: state.patients.p7.id, at: at(-1, '23:15'), after: { breakGlass: true, reason: 'Auditoría concurrente de calidad por evento centinela' } },
    { key: 'export', actor: state.users.it, facility: null, action: 'EXPORT', type: 'audit_log', id: null, at: at(-1, '09:00'), after: { rows: 120, format: 'csv' } }
  ]
  for (const entry of entries) {
    await ctx.ensureById('audit_logs', entry.key, () => ({
      actor_user_id: entry.actor,
      tenant_id: tenantId,
      facility_id: entry.facility,
      action: entry.action,
      resource_type: entry.type,
      resource_id: entry.id,
      timestamp: entry.at,
      ip: '10.20.1.15',
      request_id: ctx.uid(`request:${entry.key}`),
      before_summary: (entry as { before?: object }).before ?? null,
      after_summary: entry.after
    }))
  }

  const events = [
    { key: 'admin-signin', type: 'sign_in', outcome: 'success', user: state.users.admin, email: 'admin@sanrafael.test', at: at(-1, '07:58') },
    { key: 'physician-signin', type: 'sign_in', outcome: 'success', user: state.users.physician1, email: 'medico.general@sanrafael.test', at: new Date(Date.now() - 30 * 60_000) },
    { key: 'bad-password', type: 'sign_in', outcome: 'failure', user: state.patients.p2.userId, email: 'maria.lopez@pacientes.test', at: at(-6, '20:01'), details: { reason: 'bad_password' } },
    { key: 'reset-request', type: 'password_reset_request', outcome: 'success', user: state.patients.p2.userId, email: 'maria.lopez@pacientes.test', at: at(-6, '20:03') },
    { key: 'reset-confirm', type: 'password_reset_confirm', outcome: 'success', user: state.patients.p2.userId, email: 'maria.lopez@pacientes.test', at: at(-6, '20:09') }
  ]
  for (const event of events) {
    await ctx.ensureById('security_events', event.key, () => ({
      event_type: event.type,
      outcome: event.outcome,
      user_id: event.user,
      email: event.email,
      tenant_id: tenantId,
      ip: '181.49.120.7',
      user_agent: 'Mozilla/5.0 (seed)',
      request_id: ctx.uid(`request:security:${event.key}`),
      details: (event as { details?: object }).details ?? null,
      occurred_at: event.at
    }))
  }

  // Token de restablecimiento ya usado (solo se guarda el hash).
  await ctx.ensureById('password_reset_tokens', 'p2-self', () => ({
    user_id: state.patients.p2.userId,
    token_hash: sha256(randomBytes(32).toString('hex')),
    origin: 'self',
    tenant_id: tenantId,
    expires_at: addMinutes(at(-6, '20:03'), 30),
    used_at: at(-6, '20:09'),
    created_at: at(-6, '20:03')
  }))
}
