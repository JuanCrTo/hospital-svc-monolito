import { toIsoDate } from 'src/common/utils/date.util'
import { ServiceAuthorizationResponseDto } from '../dto/response/service-authorization-response.dto'
import { ServiceAuthorization } from '../model/service-authorization.entity'

export function mapServiceAuthorizationToDto(authorization: ServiceAuthorization, today = toIsoDate(new Date())): ServiceAuthorizationResponseDto {
  return {
    id: authorization.id,
    requestNumber: authorization.requestNumber,
    patientId: authorization.patientId,
    insuranceCoverageId: authorization.insuranceCoverageId,
    orderId: authorization.orderId,
    serviceType: authorization.serviceType,
    serviceCode: authorization.serviceCode,
    serviceName: authorization.serviceName,
    quantity: authorization.quantity,
    justification: authorization.justification,
    status: authorization.status,
    isExpired: authorization.status === 'approved' && authorization.validTo !== null && authorization.validTo < today,
    channel: authorization.channel,
    authorizationCode: authorization.authorizationCode,
    approvedQuantity: authorization.approvedQuantity,
    validFrom: authorization.validFrom,
    validTo: authorization.validTo,
    decisionNotes: authorization.decisionNotes,
    reviewedAt: authorization.reviewedAt,
    cancelledAt: authorization.cancelledAt,
    cancelReason: authorization.cancelReason,
    createdAt: authorization.createdAt,
    updatedAt: authorization.updatedAt
  }
}
