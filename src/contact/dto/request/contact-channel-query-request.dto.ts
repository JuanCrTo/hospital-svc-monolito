import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional, IsUUID } from 'class-validator'
import { CONTACT_CHANNEL_TYPES, ContactChannelType } from '../../constants/contact.constants'

export class ContactChannelQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Incluye canales institucionales + los de la sede' })
  @IsOptional()
  @IsUUID()
  facilityId?: string

  @ApiPropertyOptional({ enum: CONTACT_CHANNEL_TYPES })
  @IsOptional()
  @IsIn(CONTACT_CHANNEL_TYPES)
  type?: ContactChannelType
}
