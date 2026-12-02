import { ApiProperty } from '@nestjs/swagger'
import { BillingSummaryResponseDto } from 'src/billing/dto/response/invoice-response.dto'
import { PortalAppointmentResponseDto } from '../../../care/dto/response/portal-appointment-response.dto'

export class PortalOverviewResponseDto {
  @ApiProperty({ example: 'Juan' })
  firstName: string

  @ApiProperty({ type: PortalAppointmentResponseDto, nullable: true })
  nextAppointment: PortalAppointmentResponseDto | null

  @ApiProperty({ example: 2 })
  upcomingAppointments: number

  @ApiProperty({ example: 3 })
  unreadNotifications: number

  @ApiProperty({ type: BillingSummaryResponseDto })
  billing: BillingSummaryResponseDto

  @ApiProperty({ example: 1, description: 'PQRS radicadas o en trámite' })
  openPqrs: number

  @ApiProperty({ example: 1, description: 'Autorizaciones solicitadas o en revisión' })
  pendingAuthorizations: number
}
