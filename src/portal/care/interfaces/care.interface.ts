import { AppointmentStatus } from 'src/appointment/model/appointment.entity'
import { ClinicalOrderStatus, ClinicalOrderType } from 'src/order/model/clinical-order.entity'
import { AppointmentScope } from '../constants/care.constants'

export interface PortalAppointmentFilters {
  scope?: AppointmentScope
  status?: AppointmentStatus
}

export interface PortalOrderFilters {
  orderType?: ClinicalOrderType
  status?: ClinicalOrderStatus
}

export interface DateRangeFilters {
  from?: string
  to?: string
}

export interface NamedRef {
  id: string
  name: string
}
