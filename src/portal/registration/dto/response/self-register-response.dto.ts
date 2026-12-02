import { ApiProperty } from '@nestjs/swagger'

export class SelfRegisterResponseDto {
  @ApiProperty({ format: 'uuid' })
  userId: string

  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ format: 'uuid' })
  tenantId: string

  @ApiProperty({ example: 'paciente@example.com' })
  email: string

  @ApiProperty({ example: 'sign_in', description: 'Siguiente paso: iniciar sesión en /auth/sign-in' })
  nextStep: 'sign_in'
}

export class PortalAccessResponseDto {
  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ format: 'uuid' })
  userId: string

  @ApiProperty({ example: true })
  portalEnabled: boolean
}
