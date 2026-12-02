import { ApiProperty } from '@nestjs/swagger'
import { IsUUID } from 'class-validator'

export class LinkEmployeeUserRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Usuario con membresía activa en el tenant' })
  @IsUUID()
  userId: string
}
