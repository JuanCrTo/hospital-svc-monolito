import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class DiagnosisResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  encounterId: string

  @ApiProperty({ example: 'R10.4' })
  code: string

  @ApiProperty()
  description: string

  @ApiProperty({ enum: ['primary', 'secondary'] })
  diagnosisType: string

  @ApiProperty({ format: 'uuid' })
  diagnosedBy: string

  @ApiProperty()
  diagnosedAt: Date

  @ApiProperty({ format: 'uuid', nullable: true })
  amendsDiagnosisId: string | null

  @ApiProperty({ nullable: true })
  amendmentReason: string | null

  @ApiProperty({ description: 'Confidencial: no se muestra en el portal del paciente' })
  confidential: boolean

  @ApiProperty()
  createdAt: Date

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Enmienda que reemplaza esta versión (solo en listados)' })
  supersededById?: string | null

  @ApiPropertyOptional({ description: 'true si es la versión vigente de la diagnóstico (no ha sido enmendada)' })
  isCurrent?: boolean
}
