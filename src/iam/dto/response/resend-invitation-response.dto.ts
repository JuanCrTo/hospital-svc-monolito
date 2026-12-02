import { ApiProperty } from '@nestjs/swagger'

export class ResendInvitationResponseDto {
  @ApiProperty({ format: 'uuid', description: 'Nueva invitación; consultar su correo con GET /iam/invitations/:id' })
  invitationId: string

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt: Date
}
