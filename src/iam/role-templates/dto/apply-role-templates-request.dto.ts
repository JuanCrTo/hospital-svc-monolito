import { ApiPropertyOptional } from '@nestjs/swagger'
import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator'

export class ApplyRoleTemplatesRequestDto {
  @ApiPropertyOptional({ type: [String], example: ['physician', 'nurse'], description: 'Plantillas a aplicar; si se omite, se aplican todas' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  codes?: string[]

  @ApiPropertyOptional({
    example: false,
    default: false,
    description: 'Si el rol ya existe, reemplaza sus permisos por los de la plantilla (por defecto solo crea los que faltan)'
  })
  @IsOptional()
  @IsBoolean()
  syncPermissions?: boolean
}
