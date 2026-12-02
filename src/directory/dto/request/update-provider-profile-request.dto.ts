import { OmitType, PartialType } from '@nestjs/swagger'
import { CreateProviderProfileRequestDto } from './create-provider-profile-request.dto'

export class UpdateProviderProfileRequestDto extends PartialType(OmitType(CreateProviderProfileRequestDto, ['userId'] as const)) {}
