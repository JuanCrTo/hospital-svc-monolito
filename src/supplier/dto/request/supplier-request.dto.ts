import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import { IsBoolean, IsDateString, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator'
import {
  DEFAULT_EXPIRY_ALERT_DAYS,
  MAX_EXPIRY_ALERT_DAYS,
  MAX_SUPPLIER_PAGE_SIZE,
  SUPPLIER_BANK_ACCOUNT_TYPES,
  SUPPLIER_DOCUMENT_TYPES,
  SUPPLIER_STATUSES,
  SUPPLIER_TYPES
} from '../../constants/supplier.constants'

const NIT_PATTERN = /^[\d.\s]{6,20}(-\d)?$/

export class CreateSupplierRequestDto {
  @ApiProperty({ example: 'Droguería Salud SAS' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  tradeName?: string

  @ApiProperty({
    example: '900123456-7',
    description: 'NIT con dígito de verificación (en el campo o tras el guion); se valida con el algoritmo DIAN'
  })
  @IsString()
  @Matches(NIT_PATTERN, { message: 'El NIT solo puede contener dígitos y el dígito de verificación tras un guion' })
  taxId: string

  @ApiPropertyOptional({ description: 'Dígito de verificación, si no viene en el NIT' })
  @IsOptional()
  @Matches(/^\d$/, { message: 'El dígito de verificación debe ser un solo dígito' })
  verificationDigit?: string

  @ApiProperty({ enum: SUPPLIER_TYPES })
  @IsIn(SUPPLIER_TYPES)
  supplierType: string

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) address?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) city?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) departmentName?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) country?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) phone?: string
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: 'Correo electrónico inválido' })
  email?: string

  @ApiPropertyOptional({ description: 'Condiciones de pago en días (0 = contado)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  paymentTermsDays?: number
}

export class UpdateSupplierRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) name?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) tradeName?: string
  @ApiPropertyOptional({ enum: SUPPLIER_TYPES }) @IsOptional() @IsIn(SUPPLIER_TYPES) supplierType?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) address?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) city?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) departmentName?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) country?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) phone?: string
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: 'Correo electrónico inválido' })
  email?: string
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermsDays?: number
}

export class ChangeSupplierStatusRequestDto {
  @ApiProperty({ enum: SUPPLIER_STATUSES })
  @IsIn(SUPPLIER_STATUSES)
  status: string

  @ApiProperty({ description: 'Motivo (obligatorio en todo cambio de estado)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string
}

export class SupplierBankingRequestDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) bankName: string
  @ApiProperty({ enum: SUPPLIER_BANK_ACCOUNT_TYPES }) @IsIn(SUPPLIER_BANK_ACCOUNT_TYPES) accountType: string
  @ApiProperty({ example: '123456789012' })
  @IsString()
  @Matches(/^\d{6,30}$/, { message: 'El número de cuenta debe tener entre 6 y 30 dígitos' })
  accountNumber: string
}

export class CreateSupplierContactRequestDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) name: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) position?: string
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: 'Correo electrónico inválido' })
  email?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) phone?: string
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPrimary?: boolean
}

export class UpdateSupplierContactRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) name?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) position?: string
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: 'Correo electrónico inválido' })
  email?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) phone?: string
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPrimary?: boolean
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean
}

export class CreateSupplierDocumentRequestDto {
  @ApiProperty({ enum: SUPPLIER_DOCUMENT_TYPES }) @IsIn(SUPPLIER_DOCUMENT_TYPES) docType: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) number?: string
  @ApiPropertyOptional({ example: '2026-01-15' }) @IsOptional() @IsDateString({ strict: true }) issuedOn?: string
  @ApiPropertyOptional({ example: '2027-01-15' }) @IsOptional() @IsDateString({ strict: true }) expiresOn?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string
}

export class VoidSupplierDocumentRequestDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(300) reason: string
}

const score = () => (target: object, key: string) => {
  ApiProperty({ minimum: 1, maximum: 5 })(target, key)
  Type(() => Number)(target, key)
  IsInt()(target, key)
  Min(1)(target, key)
  Max(5)(target, key)
}

export class CreateSupplierEvaluationRequestDto {
  @score() quality: number
  @score() delivery: number
  @score() price: number
  @score() service: number
  @score() compliance: number
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) comments?: string
}

const toBool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value)

export class SupplierQueryRequestDto {
  @ApiPropertyOptional({ description: 'Texto en nombre, nombre comercial, NIT o código' }) @IsOptional() @IsString() @MaxLength(100) q?: string
  @ApiPropertyOptional({ enum: SUPPLIER_TYPES }) @IsOptional() @IsIn(SUPPLIER_TYPES) supplierType?: string
  @ApiPropertyOptional({ enum: SUPPLIER_STATUSES }) @IsOptional() @IsIn(SUPPLIER_STATUSES) status?: string
  @ApiPropertyOptional({ description: 'Solo con documentos vencidos o por vencer' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  documentAlerts?: boolean

  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number
  @ApiPropertyOptional({ default: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(MAX_SUPPLIER_PAGE_SIZE) limit?: number
}

export class SupplierExportQueryRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string
  @ApiPropertyOptional({ enum: SUPPLIER_TYPES }) @IsOptional() @IsIn(SUPPLIER_TYPES) supplierType?: string
  @ApiPropertyOptional({ enum: SUPPLIER_STATUSES }) @IsOptional() @IsIn(SUPPLIER_STATUSES) status?: string
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() documentAlerts?: boolean
}

export class ExpiringDocumentsQueryRequestDto {
  @ApiPropertyOptional({ default: DEFAULT_EXPIRY_ALERT_DAYS, description: 'Ventana en días (los ya vencidos siempre se incluyen)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_EXPIRY_ALERT_DAYS)
  days?: number
}
