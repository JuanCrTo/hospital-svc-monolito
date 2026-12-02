import { ApiProperty } from '@nestjs/swagger'
import { GLOSA_EVENT_TYPES, GLOSA_STATUSES, GlosaEventType, GlosaStatus } from '../../constants/claims-audit.constants'

export class GlosaEventResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ enum: GLOSA_EVENT_TYPES })
  eventType: GlosaEventType

  @ApiProperty({ nullable: true })
  fromStatus: GlosaStatus | null

  @ApiProperty()
  toStatus: GlosaStatus

  @ApiProperty({ nullable: true })
  amount: number | null

  @ApiProperty({ nullable: true })
  notes: string | null

  @ApiProperty({ nullable: true, type: Object })
  data: Record<string, unknown> | null

  @ApiProperty({ format: 'uuid' })
  actorId: string

  @ApiProperty()
  createdAt: Date
}

export class GlosaResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  filingId: string

  @ApiProperty({ format: 'uuid' })
  invoiceId: string

  @ApiProperty({ nullable: true, format: 'uuid' })
  invoiceLineId: string | null

  @ApiProperty()
  conceptCode: number

  @ApiProperty()
  conceptName: string

  @ApiProperty()
  specificCode: string

  @ApiProperty()
  amount: number

  @ApiProperty()
  payerObservation: string

  @ApiProperty({ enum: GLOSA_STATUSES })
  status: GlosaStatus

  @ApiProperty()
  notifiedAt: string

  @ApiProperty()
  responseDeadline: string

  @ApiProperty({ description: 'Abierta con plazo de respuesta vencido' })
  overdue: boolean

  @ApiProperty()
  extemporaneous: boolean

  @ApiProperty({ nullable: true })
  responseCode: string | null

  @ApiProperty({ nullable: true })
  acceptedAmount: number | null

  @ApiProperty({ nullable: true })
  rejectedAmount: number | null

  @ApiProperty({ nullable: true })
  responseJustification: string | null

  @ApiProperty({ nullable: true })
  responseSupports: string | null

  @ApiProperty({ nullable: true })
  respondedAt: Date | null

  @ApiProperty({ nullable: true })
  decisionNotes: string | null

  @ApiProperty({ nullable: true })
  decidedAt: Date | null

  @ApiProperty({ nullable: true })
  conciliationRecognizedAmount: number | null

  @ApiProperty({ nullable: true })
  conciliationAcceptedAmount: number | null

  @ApiProperty({ nullable: true })
  conciliationMinutes: string | null

  @ApiProperty({ nullable: true })
  conciliatedAt: Date | null

  @ApiProperty({ nullable: true })
  closedAt: Date | null

  @ApiProperty()
  createdAt: Date

  @ApiProperty({ type: [GlosaEventResponseDto], description: 'Solo en el detalle' })
  events?: GlosaEventResponseDto[]
}
