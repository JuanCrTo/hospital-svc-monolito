import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator'
import { AUTHORIZATION_SERVICE_TYPES, AuthorizationServiceType } from '../../constants/service-authorization.constants'

/** Solicitud de autorización hecha por el paciente desde el portal. */
export class RequestAuthorizationRequestDto {
  @ApiProperty({ enum: AUTHORIZATION_SERVICE_TYPES, example: 'imaging' })
  @IsIn(AUTHORIZATION_SERVICE_TYPES)
  serviceType: AuthorizationServiceType

  @ApiProperty({ example: '883210', maxLength: 40, description: 'Código CUPS del servicio' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(40)
  serviceCode: string

  @ApiProperty({ example: 'Resonancia magnética de rodilla', maxLength: 255 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  serviceName: string

  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  quantity?: number

  @ApiProperty({ example: 'Orden médica por dolor persistente de rodilla derecha', maxLength: 2000 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(2000)
  justification: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Cobertura (EPS/aseguradora) del paciente' })
  @IsOptional()
  @IsUUID()
  insuranceCoverageId?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Orden clínica que soporta la solicitud' })
  @IsOptional()
  @IsUUID()
  orderId?: string
}
