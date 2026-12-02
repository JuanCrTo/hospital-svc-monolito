import { ExceptionFilter, Catch, ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common'
import { Request, Response } from 'express'
import { QueryFailedError } from 'typeorm'

const RESTRICT_VIOLATION = '23001'
const UNIQUE_VIOLATION = '23505'
const INVALID_TEXT_REPRESENTATION = '22P02'
const EXCLUSION_VIOLATION = '23P01'

/** Restricciones de exclusión (solapamientos) con un mensaje claro y sin datos del otro registro. */
const EXCLUSION_MESSAGES: Record<string, string> = {
  ex_appointments_provider_overlap: 'Ese horario ya no está disponible: el profesional ya tiene una cita a esa hora. Elige otro.',
  ex_appointments_patient_overlap: 'El paciente ya tiene una cita que se cruza con ese horario. Elige otro.',
  ex_provider_schedules_overlap: 'The schedule overlaps another active schedule of the provider',
  ex_employee_contracts_overlap: 'The employee already has an employment contract that overlaps those dates',
  ex_payroll_periods_overlap: 'A payroll period of that type already covers part of those dates',
  ex_shift_assignments_employee_overlap: 'Employee already has a shift that overlaps that time range',
  ex_shift_periods_scope: 'A period already exists for that facility, department and dates',
  ex_appointments_room_overlap: 'El consultorio ya está reservado en ese horario. Elige otro.',
  ex_hospital_service_schedules_overlap: 'Las franjas del horario del servicio se solapan en el mismo día',
  ex_provider_schedules_room_overlap: 'The room is already assigned to another active schedule in that time slot'
}
// import { v4 as uuidv4 } from 'uuid'

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp()
    const response = ctx.getResponse<Response>()
    const request = ctx.getRequest<Request>()

    // const traceId = uuidv4()
    const timestamp = new Date().toISOString()
    const path = request.url

    const dbConflict = this.databaseConflict(exception)
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : dbConflict
          ? (dbConflict.status ?? HttpStatus.CONFLICT)
          : HttpStatus.INTERNAL_SERVER_ERROR

    const errorResponse = exception instanceof HttpException ? exception.getResponse() : dbConflict

    // `new HttpException('texto', status)` deja la respuesta como cadena: es el mensaje (antes se perdía y salía «Error interno del servidor»).
    const message =
      typeof errorResponse === 'string'
        ? errorResponse
        : errorResponse && typeof errorResponse === 'object' && 'message' in errorResponse
          ? (errorResponse as any).message
          : 'Error interno del servidor'

    // const stack = exception instanceof Error ? exception.stack : null

    const responseBody = {
      timestamp,
      message,
      success: false,
      statusCode: status,
      errorCode: (errorResponse as any)?.errorCode ?? 'INTERNAL_ERROR',
      path,
      // stack,
      // details: null,
      data: null
      // traceId
    }

    response.status(status).json(responseBody)
  }

  /**
   * Reglas de integridad que la BD hace cumplir aunque el servicio no las haya validado (p. ej. una carrera):
   * - 23001 restrict_violation: triggers de integridad clínica (mensaje propio, sin datos sensibles) → 409 con ese mensaje.
   * - 23505 unique_violation: otra petición creó el mismo registro → 409 genérico (no se expone el detalle del índice).
   * - 23P01 exclusion_violation: solapamiento de horarios (citas, agendas) → 409 con mensaje por restricción.
   */
  private databaseConflict(exception: unknown): { message: string; errorCode: string; status?: number } | null {
    if (!(exception instanceof QueryFailedError)) return null
    const driverError = exception.driverError as { code?: string; message?: string; constraint?: string } | undefined
    // 22P02 invalid_text_representation: un id con formato inválido (p. ej. no-UUID) es un error del cliente, no un 500.
    if (driverError?.code === INVALID_TEXT_REPRESENTATION)
      return { message: 'Invalid identifier format', errorCode: 'INVALID_ID', status: HttpStatus.BAD_REQUEST }
    if (driverError?.code === RESTRICT_VIOLATION) return { message: driverError.message ?? 'Operation not allowed', errorCode: 'INTEGRITY_RULE' }
    if (driverError?.code === EXCLUSION_VIOLATION)
      return { message: EXCLUSION_MESSAGES[driverError.constraint ?? ''] ?? 'The record overlaps an existing one', errorCode: 'OVERLAP' }
    if (driverError?.code === UNIQUE_VIOLATION)
      return { message: 'The record conflicts with an existing one; reload and try again', errorCode: 'CONFLICT' }
    return null
  }
}
