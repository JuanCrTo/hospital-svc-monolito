import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger'
import { IsBoolean, IsEmail, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator'
import { CONTACT_CHANNEL_STATUSES, CONTACT_CHANNEL_TYPES, ContactChannelStatus, ContactChannelType } from '../../constants/contact.constants'

const PHONE_PATTERN = /^\+?[0-9 ()-]{3,40}$/

export class CreateContactChannelRequestDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Sede; omitir para un canal institucional' })
  @IsOptional()
  @IsUUID()
  facilityId?: string

  @ApiProperty({ enum: CONTACT_CHANNEL_TYPES, example: 'emergency' })
  @IsIn(CONTACT_CHANNEL_TYPES)
  type: ContactChannelType

  @ApiProperty({ example: 'Urgencias 24 horas', maxLength: 120 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(120)
  label: string

  @ApiPropertyOptional({ example: '+57 601 555 0101', description: 'Requerido si no se envía email' })
  @ValidateIf(o => !o.email || o.phone !== undefined)
  @IsString()
  @Matches(PHONE_PATTERN, { message: 'phone must be a valid phone number' })
  phone?: string

  @ApiPropertyOptional({ example: 'citas@hospital.co', description: 'Requerido si no se envía teléfono' })
  @ValidateIf(o => !o.phone || o.email !== undefined)
  @IsEmail()
  @MaxLength(320)
  email?: string

  @ApiPropertyOptional({ example: 'Calle 100 # 15-20, Bogotá', maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string

  @ApiPropertyOptional({ example: '24/7', maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  availability?: string

  @ApiPropertyOptional({ example: true, description: 'Se muestra en la sección de emergencias' })
  @IsOptional()
  @IsBoolean()
  isEmergency?: boolean

  @ApiPropertyOptional({ example: 1, default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  displayOrder?: number

  @ApiPropertyOptional({ enum: CONTACT_CHANNEL_STATUSES, default: 'active' })
  @IsOptional()
  @IsIn(CONTACT_CHANNEL_STATUSES)
  status?: ContactChannelStatus
}

export class UpdateContactChannelRequestDto extends PartialType(OmitType(CreateContactChannelRequestDto, ['facilityId'] as const)) {}
