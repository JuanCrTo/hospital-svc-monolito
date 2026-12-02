export interface BaseEmailData {
  to: string
  subject: string
}

export interface ForgotPasswordEmailData extends BaseEmailData {
  type: 'forgot-password'
  resetLink: string
  /** Token (`password_reset_tokens.id`) al que se le registra el estado del envío. Opcional: los mensajes viejos no lo traen. */
  resetTokenId?: string
}

export interface WelcomeEmailData extends BaseEmailData {
  type: 'welcome'
  firstname: string
  /** Enlace de inicio de sesión según el destinatario (portal del paciente o personal). Opcional: los mensajes viejos en cola no lo traen. */
  loginUrl?: string
}

export interface InvitationEmailData extends BaseEmailData {
  type: 'invitation'
  inviteLink: string
  /** Invitación cuyo estado de envío se actualiza al enviar. */
  invitationId?: string
}

/** Datos comunes de los correos al paciente: el envío (`patient_email_dispatches`) cuyo estado actualiza el consumidor. */
export interface PatientEmailBase extends BaseEmailData {
  dispatchId: string
  tenantId: string
  portalLink: string
}

/** Resultado nuevo: SIN datos clínicos (ni examen, ni valores); solo el aviso y el enlace al portal. */
export interface NewResultEmailData extends PatientEmailBase {
  type: 'new-result'
}

/** Datos de la cita que sí van en el correo: fecha/hora, sede y profesional (sin motivo de consulta ni especialidad). */
export interface AppointmentEmailDetails {
  when: string
  facilityName: string
  providerName: string
}

export interface AppointmentReminderEmailData extends PatientEmailBase, AppointmentEmailDetails {
  type: 'appointment-reminder'
}

export type AppointmentConfirmationEvent = 'created' | 'rescheduled' | 'cancelled'

export interface AppointmentConfirmationEmailData extends PatientEmailBase, AppointmentEmailDetails {
  type: 'appointment-confirmation'
  event: AppointmentConfirmationEvent
}

export type PatientEmailData = NewResultEmailData | AppointmentReminderEmailData | AppointmentConfirmationEmailData

export type EmailData = ForgotPasswordEmailData | WelcomeEmailData | InvitationEmailData | PatientEmailData
