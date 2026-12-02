import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import { IsBoolean, IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator'
import { MAX_CATALOG_PAGE_SIZE, MAX_IMPORT_CSV_CHARS } from '../../constants/catalog.constants'

const toBool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value)

export class CreateCatalogTypeRequestDto {
  @ApiProperty({ example: 'motivo_traslado', description: 'Minúsculas, dígitos y guion bajo (2 a 50), no puede coincidir con un tipo del sistema' })
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{1,49}$/, {
    message: 'El código del tipo debe empezar por letra minúscula y usar solo minúsculas, dígitos y guion bajo (2 a 50)'
  })
  code: string

  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(150) name: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) description?: string

  @ApiPropertyOptional({ example: '^TR-[0-9]{3}$', description: 'Expresión regular (anclada con ^ y $) que deben cumplir los códigos de los ítems' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Matches(/^\^.*\$$/, { message: 'El patrón debe empezar con ^ y terminar con $' })
  codePattern?: string
}

export class UpdateCatalogTypeRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(150) name?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) description?: string
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean
}

export class CatalogTypeQueryRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string
  @ApiPropertyOptional({ description: 'true = solo del sistema, false = solo propios del hospital' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  system?: boolean

  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() active?: boolean
}

const ORDER = { minimum: -100000, maximum: 100000 }

export class CreateCatalogItemRequestDto {
  @ApiProperty({ example: 'CAN-01', description: 'Se guarda en mayúsculas; debe cumplir el patrón del catálogo' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code: string

  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) name: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) description?: string
  @ApiPropertyOptional(ORDER) @IsOptional() @IsInt() @Min(-100000) @Max(100000) sortOrder?: number
  @ApiPropertyOptional({ example: '2026-01-01', description: 'Por defecto, hoy' }) @IsOptional() @IsDateString({ strict: true }) validFrom?: string
  @ApiPropertyOptional({ example: '2027-01-01' }) @IsOptional() @IsDateString({ strict: true }) validTo?: string
}

export class UpdateCatalogItemRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) name?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) description?: string
  @ApiPropertyOptional(ORDER) @IsOptional() @IsInt() @Min(-100000) @Max(100000) sortOrder?: number
  @ApiPropertyOptional() @IsOptional() @IsDateString({ strict: true }) validFrom?: string
  @ApiPropertyOptional({ description: 'Fin de vigencia; null quita el límite' }) @IsOptional() @IsDateString({ strict: true }) validTo?: string | null
  @ApiPropertyOptional({ description: 'Motivo del cambio (opcional)' }) @IsOptional() @IsString() @MaxLength(300) reason?: string
}

export class ChangeCatalogItemStatusRequestDto {
  @ApiProperty() @IsBoolean() isActive: boolean
  @ApiProperty({ description: 'Motivo (obligatorio al inactivar o reactivar)' }) @IsString() @IsNotEmpty() @MaxLength(300) reason: string
}

export class CatalogItemQueryRequestDto {
  @ApiPropertyOptional({ description: 'Texto en código, nombre o descripción' }) @IsOptional() @IsString() @MaxLength(100) q?: string
  @ApiPropertyOptional({ description: 'Filtra por activo / inactivo' }) @IsOptional() @Transform(toBool) @IsBoolean() active?: boolean
  @ApiPropertyOptional({ description: 'true = solo ítems vigentes hoy (activos y dentro de su vigencia)' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  effective?: boolean

  @ApiPropertyOptional({ description: 'Solo ítems vigentes en esa fecha' }) @IsOptional() @IsDateString({ strict: true }) effectiveOn?: string
  @ApiPropertyOptional({ enum: ['all', 'global', 'hospital'], default: 'all' })
  @IsOptional()
  @Matches(/^(all|global|hospital)$/, { message: 'scope debe ser all, global o hospital' })
  scope?: string

  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number
  @ApiPropertyOptional({ default: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(MAX_CATALOG_PAGE_SIZE) limit?: number
}

export class CatalogItemExportQueryRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() active?: boolean
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() effective?: boolean
  @ApiPropertyOptional() @IsOptional() @IsDateString({ strict: true }) effectiveOn?: string
  @ApiPropertyOptional({ enum: ['all', 'global', 'hospital'] })
  @IsOptional()
  @Matches(/^(all|global|hospital)$/, { message: 'scope debe ser all, global o hospital' })
  scope?: string
}

export class ValidateCatalogItemQueryRequestDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(40) code: string
  @ApiPropertyOptional({ description: 'Fecha de referencia (por defecto, hoy)' }) @IsOptional() @IsDateString({ strict: true }) on?: string
}

export class ImportCatalogItemsRequestDto {
  @ApiProperty({ description: 'CSV con encabezado: code,name,description,sort_order,valid_from,valid_to (code y name obligatorias)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_IMPORT_CSV_CHARS)
  csv: string

  @ApiPropertyOptional({ description: 'true = solo valida y resume, sin escribir' })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean
}
