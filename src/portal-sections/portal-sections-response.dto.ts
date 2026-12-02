import { ApiProperty } from '@nestjs/swagger'

/**
 * Qué secciones condicionales del menú del portal tienen contenido para el paciente de la sesión.
 * Las secciones no listadas aquí se muestran siempre.
 */
export class PortalSectionsResponseDto {
  @ApiProperty({ example: true, description: 'Tiene al menos una factura emitida a su nombre (no borrador)' })
  billing: boolean

  @ApiProperty({ example: false, description: 'Tiene cobertura activa o al menos una solicitud de autorización' })
  authorizations: boolean

  @ApiProperty({ example: false, description: 'Tiene una cobertura (convenio/EPS) activa registrada' })
  hasCoverage: boolean
}
