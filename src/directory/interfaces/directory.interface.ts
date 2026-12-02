export interface ProviderDirectoryFilters {
  specialtyId?: string
  facilityId?: string
  search?: string
  onlyBookable?: boolean
  includeInactive?: boolean
}

export interface AvailabilityQuery {
  tenantId: string
  providerUserId: string
  facilityId?: string | null
  /** null = "hoy" local de cada sede */
  fromDate: string | null
  toDate: string | null
}

export interface AvailableSlotRow {
  schedule_id: string
  facility_id: string
  facility_name: string
  timezone: string
  starts_at: Date
  ends_at: Date
}

export interface ProviderFacilityRow {
  provider_user_id: string
  facility_id: string
  facility_name: string
}
