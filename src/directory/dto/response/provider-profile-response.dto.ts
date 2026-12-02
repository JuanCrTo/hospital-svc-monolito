import { ApiProperty } from '@nestjs/swagger'
import { PROVIDER_PROFILE_STATUSES } from '../../constants/directory.constants'
import { SpecialtySummaryDto } from './specialty-response.dto'

export class ProviderFacilityDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ example: 'Sede Norte' })
  name: string
}

export class ProviderProfileResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid', description: 'Id del usuario profesional; se usa como providerId al agendar' })
  providerId: string

  @ApiProperty({ example: 'Dra. Laura Gómez' })
  displayName: string

  @ApiProperty({ example: 'Médica especialista en cardiología' })
  professionalTitle: string

  @ApiProperty({ nullable: true, example: 'RM-123456' })
  licenseNumber: string | null

  @ApiProperty({ nullable: true })
  bio: string | null

  @ApiProperty({ nullable: true, example: 10 })
  yearsOfExperience: number | null

  @ApiProperty({ nullable: true, example: 'Español, Inglés' })
  languages: string | null

  @ApiProperty({ nullable: true })
  photoUrl: string | null

  @ApiProperty({ example: true })
  acceptsOnlineBooking: boolean

  @ApiProperty({ enum: PROVIDER_PROFILE_STATUSES })
  status: string

  @ApiProperty({ type: [SpecialtySummaryDto] })
  specialties: SpecialtySummaryDto[]

  @ApiProperty({ type: [ProviderFacilityDto] })
  facilities: ProviderFacilityDto[]
}
