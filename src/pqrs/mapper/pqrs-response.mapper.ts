import { toIsoDate } from 'src/common/utils/date.util'
import { PQRS_OPEN_STATUSES } from '../constants/pqrs.constants'
import { PqrsMessageResponseDto, PqrsResponseDto } from '../dto/response/pqrs-response.dto'
import { PqrsMessage } from '../model/pqrs-message.entity'
import { PqrsRequest } from '../model/pqrs-request.entity'

export interface PqrsMapOptions {
  /** Incluye datos internos (responsable). Falso para el portal. */
  internal?: boolean
}

export function mapPqrsMessageToDto(message: PqrsMessage): PqrsMessageResponseDto {
  return { id: message.id, authorType: message.authorType, message: message.message, createdAt: message.createdAt }
}

export function mapPqrsToDto(pqrs: PqrsRequest, options: PqrsMapOptions = {}): PqrsResponseDto {
  const dto: PqrsResponseDto = {
    id: pqrs.id,
    filedNumber: pqrs.filedNumber,
    patientId: pqrs.patientId,
    facilityId: pqrs.facilityId,
    type: pqrs.type,
    channel: pqrs.channel,
    subject: pqrs.subject,
    description: pqrs.description,
    status: pqrs.status,
    priority: pqrs.priority,
    dueDate: pqrs.dueDate,
    isOverdue: PQRS_OPEN_STATUSES.includes(pqrs.status) && pqrs.dueDate < toIsoDate(new Date()),
    response: pqrs.response,
    respondedAt: pqrs.respondedAt,
    closedAt: pqrs.closedAt,
    satisfactionRating: pqrs.satisfactionRating,
    satisfactionComment: pqrs.satisfactionComment,
    createdAt: pqrs.createdAt,
    updatedAt: pqrs.updatedAt,
    messages: Array.isArray(pqrs.messages)
      ? [...pqrs.messages].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map(mapPqrsMessageToDto)
      : undefined
  }
  if (options.internal) dto.assignedTo = pqrs.assignedTo
  return dto
}
