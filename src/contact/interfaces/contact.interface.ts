import { ContactChannelType } from '../constants/contact.constants'

export interface ContactChannelFilters {
  facilityId?: string
  type?: ContactChannelType
  emergencyOnly?: boolean
  includeInactive?: boolean
}
