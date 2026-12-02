import { ApiProperty } from '@nestjs/swagger'
import { TenantAdminResponseDto } from './tenant-admin-response.dto'
import { TenantResponseDto } from './tenant-response.dto'

/** Alta de hospital: los datos del hospital más el resultado de asignar el administrador inicial (si se pidió). */
export class CreateTenantResponseDto extends TenantResponseDto {
  @ApiProperty({
    type: TenantAdminResponseDto,
    nullable: true,
    description:
      'Resultado de asignar el administrador (`adminEmail`); trae `invitationId` para consultar si el correo salió. null si no se pidió administrador'
  })
  adminGrant: TenantAdminResponseDto | null
}
