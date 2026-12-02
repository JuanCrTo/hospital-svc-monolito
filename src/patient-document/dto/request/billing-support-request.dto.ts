import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'
import { BILLING_SUPPORT_CATEGORIES, BillingSupportCategory } from '../../constants/patient-document.constants'

/**
 * Campos multipart de un soporte de facturación. Según la categoría se exige su recurso:
 * `invoice_support` → `invoiceId`, `claim_response` → `glosaId`, `authorization_support` → `serviceAuthorizationId`.
 */
export class UploadBillingSupportRequestDto {
  @ApiProperty({ enum: BILLING_SUPPORT_CATEGORIES, example: 'invoice_support' })
  @IsIn(BILLING_SUPPORT_CATEGORIES)
  category: BillingSupportCategory

  @ApiProperty({ example: 'Factura electrónica FE-1023 (PDF)', maxLength: 200 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  title: string

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Factura (invoice_support)' })
  @IsOptional()
  @IsUUID()
  invoiceId?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Glosa respondida (claim_response)' })
  @IsOptional()
  @IsUUID()
  glosaId?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Autorización de la aseguradora (authorization_support)' })
  @IsOptional()
  @IsUUID()
  serviceAuthorizationId?: string
}

export class UploadBillingSupportMultipartDto extends UploadBillingSupportRequestDto {
  @ApiProperty({ type: 'string', format: 'binary', description: 'PDF, PNG, JPEG, TIFF o DICOM' })
  file: unknown
}

/** Filtro de soportes: exige exactamente una referencia (factura, glosa o autorización). */
export class BillingSupportQueryRequestDto {
  @ApiPropertyOptional({ enum: BILLING_SUPPORT_CATEGORIES })
  @IsOptional()
  @IsIn(BILLING_SUPPORT_CATEGORIES)
  category?: BillingSupportCategory

  @ApiPropertyOptional({ format: 'uuid', description: 'Soportes de esta factura (incluye respuestas a sus glosas)' })
  @IsOptional()
  @IsUUID()
  invoiceId?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  glosaId?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  serviceAuthorizationId?: string
}
