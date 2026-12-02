import { ApiProperty } from '@nestjs/swagger'
import { PATIENT_DOCUMENT_CATEGORIES, PATIENT_DOCUMENT_SOURCES } from '../../constants/patient-document.constants'

export class PatientDocumentResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  patientId: string

  @ApiProperty({ nullable: true, type: String, format: 'uuid', description: 'Encuentro al que pertenece, si aplica' })
  encounterId: string | null

  @ApiProperty({ nullable: true, type: String, format: 'uuid', description: 'Factura del soporte de facturación o de la glosa' })
  invoiceId: string | null

  @ApiProperty({ nullable: true, type: String, format: 'uuid', description: 'Glosa respondida con este soporte' })
  glosaId: string | null

  @ApiProperty({ nullable: true, type: String, format: 'uuid', description: 'Autorización de la aseguradora que respalda' })
  serviceAuthorizationId: string | null

  @ApiProperty({ enum: PATIENT_DOCUMENT_CATEGORIES })
  category: string

  @ApiProperty({ example: 'Carné EPS 2026' })
  title: string

  @ApiProperty({ nullable: true })
  description: string | null

  @ApiProperty({ enum: PATIENT_DOCUMENT_SOURCES, description: 'Quién cargó el documento' })
  source: string

  @ApiProperty({ example: 'carne-eps.pdf' })
  originalName: string

  @ApiProperty({ example: 'application/pdf' })
  mimeType: string

  @ApiProperty({ example: 204800 })
  sizeBytes: number

  @ApiProperty()
  createdAt: Date
}

/** Adjunto clínico (orden, resultado de laboratorio o imagen) visible para el paciente. */
export class ClinicalDocumentResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  orderId: string

  @ApiProperty({ example: 'Hemograma completo' })
  orderName: string

  @ApiProperty({ enum: ['lab', 'imaging'] })
  orderType: string

  @ApiProperty({ enum: ['order', 'lab_result', 'imaging'] })
  category: string

  @ApiProperty({ example: 'resultado.pdf' })
  originalName: string

  @ApiProperty({ example: 'application/pdf' })
  mimeType: string

  @ApiProperty({ example: 204800 })
  sizeBytes: number

  @ApiProperty()
  createdAt: Date
}
