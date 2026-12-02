import { AppointmentConfirmationEvent } from './interfaces/email.interface'

/** Textos de los correos al paciente. Sin datos clínicos: ni examen, ni diagnóstico, ni valores, ni motivo de la cita. */
export const PATIENT_EMAIL_SUBJECTS = {
  newResult: 'Tienes un resultado nuevo en el portal - Hospital Yellow',
  reminder: 'Recordatorio de tu cita - Hospital Yellow',
  confirmation: {
    created: 'Tu cita quedó agendada - Hospital Yellow',
    rescheduled: 'Tu cita fue reprogramada - Hospital Yellow',
    cancelled: 'Tu cita fue cancelada - Hospital Yellow'
  } as Record<AppointmentConfirmationEvent, string>
}

export function confirmationCopy(event: AppointmentConfirmationEvent): { heading: string; intro: string } | null {
  switch (event) {
    case 'created':
      return { heading: 'Tu cita quedó agendada', intro: 'Te confirmamos la cita que se agendó a tu nombre.' }
    case 'rescheduled':
      return { heading: 'Tu cita fue reprogramada', intro: 'Tu cita cambió de fecha u hora. Estos son los nuevos datos.' }
    case 'cancelled':
      return { heading: 'Tu cita fue cancelada', intro: 'La siguiente cita fue cancelada. Si necesitas atención, agenda una nueva desde el portal.' }
    default:
      return null
  }
}
