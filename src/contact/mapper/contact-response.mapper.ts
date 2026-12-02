import { ContactChannelResponseDto, EmergencyContactResponseDto } from '../dto/response/contact-response.dto'
import { ContactChannel } from '../model/contact-channel.entity'
import { PatientEmergencyContact } from '../model/patient-emergency-contact.entity'

export function mapContactChannelToDto(channel: ContactChannel): ContactChannelResponseDto {
  return {
    id: channel.id,
    facilityId: channel.facilityId,
    type: channel.type,
    label: channel.label,
    phone: channel.phone,
    email: channel.email,
    address: channel.address,
    availability: channel.availability,
    isEmergency: channel.isEmergency,
    displayOrder: channel.displayOrder,
    status: channel.status
  }
}

export function mapEmergencyContactToDto(contact: PatientEmergencyContact): EmergencyContactResponseDto {
  return {
    id: contact.id,
    fullName: contact.fullName,
    relationship: contact.relationship,
    phone: contact.phone,
    alternatePhone: contact.alternatePhone,
    email: contact.email,
    isPrimary: contact.isPrimary,
    createdAt: contact.createdAt,
    updatedAt: contact.updatedAt
  }
}
