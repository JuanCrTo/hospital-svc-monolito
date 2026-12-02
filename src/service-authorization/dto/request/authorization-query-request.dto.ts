import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional, IsUUID } from 'class-validator'
import {
  AUTHORIZATION_SERVICE_TYPES,
  AUTHORIZATION_STATUSES,
  AuthorizationServiceType,
  AuthorizationStatus
} from '../../constants/service-authorization.constants'

export class AuthorizationQueryRequestDto {
  @ApiPropertyOptional({ enum: AUTHORIZATION_STATUSES })
  @IsOptional()
  @IsIn(AUTHORIZATION_STATUSES)
  status?: AuthorizationStatus

  @ApiPropertyOptional({ enum: AUTHORIZATION_SERVICE_TYPES })
  @IsOptional()
  @IsIn(AUTHORIZATION_SERVICE_TYPES)
  serviceType?: AuthorizationServiceType
}

export class StaffAuthorizationQueryRequestDto extends AuthorizationQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  patientId?: string
}
