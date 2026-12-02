import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'
import { GENERAL_DOCUMENT_CATEGORIES, PatientDocumentCategory } from '../../constants/patient-document.constants'

/** Campos multipart que acompañan al archivo (`file`). */
export class UploadPatientDocumentRequestDto {
  @ApiProperty({ enum: GENERAL_DOCUMENT_CATEGORIES, example: 'insurance_card' })
  @IsIn(GENERAL_DOCUMENT_CATEGORIES)
  category: PatientDocumentCategory

  @ApiProperty({ example: 'Carné EPS 2026', maxLength: 200 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  title: string

  @ApiPropertyOptional({ example: 'Frente y reverso', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Encuentro al que pertenece (solo personal): consentimiento, incapacidad, epicrisis' })
  @IsOptional()
  @IsUUID()
  encounterId?: string
}

/** Esquema Swagger del multipart completo. */
export class UploadPatientDocumentMultipartDto extends UploadPatientDocumentRequestDto {
  @ApiProperty({ type: 'string', format: 'binary', description: 'PDF, PNG, JPEG, TIFF o DICOM' })
  file: unknown
}
