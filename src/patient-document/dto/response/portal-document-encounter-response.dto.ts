import { ApiProperty } from '@nestjs/swagger'

/** Atención (encuentro) a la que el hospital ligó documentos del paciente, resumida para el portal. */
export class PortalDocumentEncounterResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ description: 'Inicio de la atención' })
  openedAt: string

  @ApiProperty({ nullable: true, type: String, description: 'Cierre de la atención' })
  closedAt: string | null

  @ApiProperty({ example: 'closed' })
  status: string

  @ApiProperty({ nullable: true, type: String, description: 'Motivo de la atención' })
  reason: string | null

  @ApiProperty({ nullable: true, type: String, description: 'Profesional que atendió (nombre del directorio)' })
  providerName: string | null

  @ApiProperty({ nullable: true, type: String, description: 'Sede de la atención' })
  facilityName: string | null

  @ApiProperty({ description: 'Documentos visibles ligados a la atención' })
  documentCount: number
}
