import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger'
import { IsBoolean, IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator'
import { EMERGENCY_CONTACT_RELATIONSHIPS, EmergencyContactRelationship } from '../../constants/contact.constants'

const PHONE_PATTERN = /^\+?[0-9 ()-]{7,40}$/

export class CreateEmergencyContactRequestDto {
  @ApiProperty({ example: 'María Pérez Gómez', maxLength: 200 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  fullName: string

  @ApiProperty({ enum: EMERGENCY_CONTACT_RELATIONSHIPS, example: 'parent' })
  @IsIn(EMERGENCY_CONTACT_RELATIONSHIPS)
  relationship: EmergencyContactRelationship

  @ApiProperty({ example: '+57 300 111 2233' })
  @IsString()
  @Matches(PHONE_PATTERN, { message: 'phone must be a valid phone number' })
  phone: string

  @ApiPropertyOptional({ example: '+57 601 555 0101' })
  @IsOptional()
  @IsString()
  @Matches(PHONE_PATTERN, { message: 'alternatePhone must be a valid phone number' })
  alternatePhone?: string

  @ApiPropertyOptional({ example: 'maria@example.com' })
  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  email?: string

  @ApiPropertyOptional({ example: true, default: false, description: 'Contacto principal (solo uno)' })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean
}

export class UpdateEmergencyContactRequestDto extends PartialType(CreateEmergencyContactRequestDto) {}
