import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional, IsUUID } from 'class-validator'
import { GENERAL_DOCUMENT_CATEGORIES, PatientDocumentCategory } from '../../constants/patient-document.constants'

export class PatientDocumentQueryRequestDto {
  @ApiPropertyOptional({ enum: GENERAL_DOCUMENT_CATEGORIES })
  @IsOptional()
  @IsIn(GENERAL_DOCUMENT_CATEGORIES)
  category?: PatientDocumentCategory

  @ApiPropertyOptional({ format: 'uuid', description: 'Solo los documentos de este encuentro' })
  @IsOptional()
  @IsUUID()
  encounterId?: string
}
