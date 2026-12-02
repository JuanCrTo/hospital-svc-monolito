import { ApiProperty } from '@nestjs/swagger'

export class TenantAdminResponseDto {
  @ApiProperty({ format: 'uuid' })
  tenantId: string

  @ApiProperty({ format: 'uuid' })
  userId: string

  @ApiProperty({ format: 'uuid' })
  membershipId: string

  @ApiProperty({ format: 'uuid' })
  roleId: string

  @ApiProperty({ example: 64, description: 'Permisos que tiene el rol tenant_admin tras sincronizar' })
  permissionCount: number

  @ApiProperty({ description: 'Se envió una invitación por correo (la persona no tenía cuenta o aún no la había activado)' })
  invitationSent: boolean

  @ApiProperty({ nullable: true, type: String, format: 'uuid', description: 'Para consultar luego si el correo salió' })
  invitationId: string | null

  @ApiProperty({ nullable: true, description: 'Vencimiento de la invitación (72 h); null si no se envió' })
  invitationExpiresAt: Date | null
}
