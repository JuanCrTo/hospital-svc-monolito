import { ApiProperty } from '@nestjs/swagger'
import { AUTHORIZATION_CHANNELS, AUTHORIZATION_SERVICE_TYPES, AUTHORIZATION_STATUSES } from '../../constants/service-authorization.constants'

export class ServiceAuthorizationResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ example: 'AUT-2026-000001' })
  requestNumber: string

  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ format: 'uuid', nullable: true })
  insuranceCoverageId: string | null

  @ApiProperty({ format: 'uuid', nullable: true })
  orderId: string | null

  @ApiProperty({ enum: AUTHORIZATION_SERVICE_TYPES })
  serviceType: string

  @ApiProperty({ example: '883210' })
  serviceCode: string

  @ApiProperty({ example: 'Resonancia magnética de rodilla' })
  serviceName: string

  @ApiProperty({ example: 1 })
  quantity: number

  @ApiProperty()
  justification: string

  @ApiProperty({ enum: AUTHORIZATION_STATUSES })
  status: string

  @ApiProperty({ example: false, description: 'Aprobada pero con vigencia vencida' })
  isExpired: boolean

  @ApiProperty({ enum: AUTHORIZATION_CHANNELS })
  channel: string

  @ApiProperty({ nullable: true, example: 'EPS-AUT-778899' })
  authorizationCode: string | null

  @ApiProperty({ nullable: true })
  approvedQuantity: number | null

  @ApiProperty({ nullable: true, example: '2026-11-14' })
  validFrom: string | null

  @ApiProperty({ nullable: true, example: '2027-02-14' })
  validTo: string | null

  @ApiProperty({ nullable: true })
  decisionNotes: string | null

  @ApiProperty({ nullable: true })
  reviewedAt: Date | null

  @ApiProperty({ nullable: true })
  cancelledAt: Date | null

  @ApiProperty({ nullable: true })
  cancelReason: string | null

  @ApiProperty()
  createdAt: Date

  @ApiProperty()
  updatedAt: Date
}
