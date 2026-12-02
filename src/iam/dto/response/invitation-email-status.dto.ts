import { ApiProperty } from '@nestjs/swagger'

export class InvitationEmailStatusDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ enum: ['pending', 'sent', 'failed'], description: 'pending: en cola · sent: el proveedor de correo lo aceptó · failed: no salió' })
  emailStatus: 'pending' | 'sent' | 'failed'

  @ApiProperty({ nullable: true, type: String, description: 'Motivo del fallo cuando emailStatus es failed' })
  emailError: string | null

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt: Date

  @ApiProperty()
  accepted: boolean

  @ApiProperty({ description: 'Una invitación más reciente la reemplazó' })
  revoked: boolean
}
