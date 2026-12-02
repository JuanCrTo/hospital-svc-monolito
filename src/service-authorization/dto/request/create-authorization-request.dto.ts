import { ApiProperty } from '@nestjs/swagger'
import { IsUUID } from 'class-validator'
import { RequestAuthorizationRequestDto } from './request-authorization-request.dto'

/** Solicitud radicada por el personal en nombre del paciente. */
export class CreateAuthorizationRequestDto extends RequestAuthorizationRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  patientId: string
}
