import { ApiProperty } from '@nestjs/swagger'

export class RoleTemplateResponseDto {
  @ApiProperty({ example: 'physician' })
  code: string

  @ApiProperty({ example: 'Médico' })
  name: string

  @ApiProperty()
  description: string

  @ApiProperty({ enum: ['tenant', 'facility'], description: 'Alcance recomendado al asignar: todo el hospital o una sede' })
  scope: string

  @ApiProperty({ type: [String], example: ['Médico general', 'Médico especialista'] })
  positions: string[]

  @ApiProperty({ type: [String] })
  permissions: string[]

  @ApiProperty({ example: true, description: 'El hospital ya tiene un rol con este código' })
  installed: boolean

  @ApiProperty({ example: true, description: 'Los permisos del rol instalado coinciden con la plantilla' })
  inSync: boolean
}

export class ApplyRoleTemplatesResponseDto {
  @ApiProperty({ type: [String], example: ['physician', 'nurse'] })
  created: string[]

  @ApiProperty({ type: [String], example: [] })
  updated: string[]

  @ApiProperty({ type: [String], description: 'Ya existían y no se modificaron (syncPermissions = false)' })
  skipped: string[]
}
