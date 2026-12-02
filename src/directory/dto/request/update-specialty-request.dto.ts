import { OmitType, PartialType } from '@nestjs/swagger'
import { CreateSpecialtyRequestDto } from './create-specialty-request.dto'

export class UpdateSpecialtyRequestDto extends PartialType(OmitType(CreateSpecialtyRequestDto, ['code'] as const)) {}
