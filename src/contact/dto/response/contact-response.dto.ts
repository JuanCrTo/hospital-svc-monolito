import { ApiProperty } from '@nestjs/swagger'
import { CONTACT_CHANNEL_STATUSES, CONTACT_CHANNEL_TYPES, EMERGENCY_CONTACT_RELATIONSHIPS } from '../../constants/contact.constants'

export class ContactChannelResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid', nullable: true })
  facilityId: string | null

  @ApiProperty({ enum: CONTACT_CHANNEL_TYPES })
  type: string

  @ApiProperty({ example: 'Urgencias 24 horas' })
  label: string

  @ApiProperty({ nullable: true, example: '+57 601 555 0101' })
  phone: string | null

  @ApiProperty({ nullable: true })
  email: string | null

  @ApiProperty({ nullable: true })
  address: string | null

  @ApiProperty({ nullable: true, example: '24/7' })
  availability: string | null

  @ApiProperty({ example: true })
  isEmergency: boolean

  @ApiProperty({ example: 1 })
  displayOrder: number

  @ApiProperty({ enum: CONTACT_CHANNEL_STATUSES })
  status: string
}

export class EmergencyContactResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ example: 'María Pérez Gómez' })
  fullName: string

  @ApiProperty({ enum: EMERGENCY_CONTACT_RELATIONSHIPS })
  relationship: string

  @ApiProperty({ example: '+57 300 111 2233' })
  phone: string

  @ApiProperty({ nullable: true })
  alternatePhone: string | null

  @ApiProperty({ nullable: true })
  email: string | null

  @ApiProperty({ example: true })
  isPrimary: boolean

  @ApiProperty()
  createdAt: Date

  @ApiProperty()
  updatedAt: Date
}

export class EmergencyInfoResponseDto {
  @ApiProperty({ example: '123', description: 'Línea nacional de emergencias' })
  nationalEmergencyNumber: string

  @ApiProperty()
  guidance: string

  @ApiProperty({ type: [ContactChannelResponseDto], description: 'Líneas de urgencias y ambulancias del hospital' })
  hospitalChannels: ContactChannelResponseDto[]

  @ApiProperty({ type: [EmergencyContactResponseDto], description: 'Mis contactos de emergencia' })
  myEmergencyContacts: EmergencyContactResponseDto[]
}
