import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class ClinicalNoteResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  encounterId: string

  @ApiProperty({ format: 'uuid' })
  authorId: string

  @ApiProperty({ enum: ['evolution', 'admission', 'discharge'] })
  noteType: string

  @ApiProperty()
  content: string

  @ApiProperty({ format: 'uuid', nullable: true })
  amendsNoteId: string | null

  @ApiProperty({ nullable: true })
  amendmentReason: string | null

  @ApiProperty({ description: 'Confidencial: no se muestra en el portal del paciente' })
  confidential: boolean

  @ApiProperty()
  createdAt: Date

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Enmienda que reemplaza esta versión (solo en listados)' })
  supersededById?: string | null

  @ApiPropertyOptional({ description: 'true si es la versión vigente de la nota (no ha sido enmendada)' })
  isCurrent?: boolean
}
