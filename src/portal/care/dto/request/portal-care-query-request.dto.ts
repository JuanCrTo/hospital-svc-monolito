import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsISO8601, IsOptional } from 'class-validator'
import { AppointmentStatus } from 'src/appointment/model/appointment.entity'
import { ClinicalOrderStatus, ClinicalOrderType } from 'src/order/model/clinical-order.entity'
import { APPOINTMENT_SCOPES, AppointmentScope } from '../../constants/care.constants'

const APPOINTMENT_STATUSES: AppointmentStatus[] = ['scheduled', 'checked_in', 'cancelled', 'completed', 'no_show']
const ORDER_TYPES: ClinicalOrderType[] = ['lab', 'imaging']
const ORDER_STATUSES: ClinicalOrderStatus[] = ['requested', 'in_progress', 'completed', 'cancelled']

export class PortalAppointmentQueryRequestDto {
  @ApiPropertyOptional({ enum: APPOINTMENT_SCOPES, default: 'all', description: 'Próximas, pasadas (historial) o todas' })
  @IsOptional()
  @IsIn(APPOINTMENT_SCOPES)
  scope?: AppointmentScope

  @ApiPropertyOptional({ enum: APPOINTMENT_STATUSES })
  @IsOptional()
  @IsIn(APPOINTMENT_STATUSES)
  status?: AppointmentStatus
}

export class PortalOrderQueryRequestDto {
  @ApiPropertyOptional({ enum: ORDER_TYPES })
  @IsOptional()
  @IsIn(ORDER_TYPES)
  orderType?: ClinicalOrderType

  @ApiPropertyOptional({ enum: ORDER_STATUSES })
  @IsOptional()
  @IsIn(ORDER_STATUSES)
  status?: ClinicalOrderStatus
}

export class PortalDateRangeQueryRequestDto {
  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @IsISO8601()
  from?: string

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsISO8601()
  to?: string
}
