import { AvailableSlotRow } from '../interfaces/directory.interface'
import { AvailableSlotResponseDto } from '../dto/response/available-slot-response.dto'
import { ProviderFacilityDto, ProviderProfileResponseDto } from '../dto/response/provider-profile-response.dto'
import { SpecialtyResponseDto, SpecialtySummaryDto } from '../dto/response/specialty-response.dto'
import { ProviderProfile } from '../model/provider-profile.entity'
import { Specialty } from '../model/specialty.entity'

export function mapSpecialtyToDto(specialty: Specialty): SpecialtyResponseDto {
  return {
    id: specialty.id,
    code: specialty.code,
    name: specialty.name,
    description: specialty.description,
    status: specialty.status,
    createdAt: specialty.createdAt,
    updatedAt: specialty.updatedAt
  }
}

export function mapSpecialtySummary(specialty: Specialty): SpecialtySummaryDto {
  return { id: specialty.id, code: specialty.code, name: specialty.name }
}

export function mapProviderProfileToDto(profile: ProviderProfile, facilities: ProviderFacilityDto[] = []): ProviderProfileResponseDto {
  return {
    id: profile.id,
    providerId: profile.userId,
    displayName: profile.displayName,
    professionalTitle: profile.professionalTitle,
    licenseNumber: profile.licenseNumber,
    bio: profile.bio,
    yearsOfExperience: profile.yearsOfExperience,
    languages: profile.languages,
    photoUrl: profile.photoUrl,
    acceptsOnlineBooking: profile.acceptsOnlineBooking,
    status: profile.status,
    specialties: (profile.specialties ?? []).map(mapSpecialtySummary),
    facilities
  }
}

export function mapAvailableSlot(row: AvailableSlotRow): AvailableSlotResponseDto {
  const startsAt = new Date(row.starts_at)
  const endsAt = new Date(row.ends_at)
  return {
    scheduleId: row.schedule_id,
    facilityId: row.facility_id,
    facilityName: row.facility_name,
    timezone: row.timezone,
    startsAt,
    endsAt,
    durationMinutes: Math.round((endsAt.getTime() - startsAt.getTime()) / 60_000)
  }
}
