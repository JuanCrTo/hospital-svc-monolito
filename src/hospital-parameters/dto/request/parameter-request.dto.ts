import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsDefined,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min
} from 'class-validator'
import { MAX_PARAMETER_PAGE_SIZE, PARAMETER_REQUEST_STATUSES, PARAMETER_SCOPES, PARAMETER_VALUE_TYPES } from '../../constants/parameter.constants'

const toBool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value)
const CODE_MESSAGE = 'El código debe iniciar con letra minúscula y usar solo minúsculas, dígitos, guion bajo o punto (3 a 80 caracteres)'

export class CreateParameterDefinitionRequestDto {
  @ApiProperty({ example: 'agenda.min_cita_minutos' })
  @IsString()
  @Matches(/^[a-z][a-z0-9_.]{2,79}$/, { message: CODE_MESSAGE })
  code: string

  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) name: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) description?: string
  @ApiProperty({ enum: PARAMETER_VALUE_TYPES }) @IsIn(PARAMETER_VALUE_TYPES) valueType: string
  @ApiPropertyOptional({
    enum: PARAMETER_SCOPES,
    default: 'hospital',
    description: 'hospital: un solo valor; facility: valor por hospital y/o por sede'
  })
  @IsOptional()
  @IsIn(PARAMETER_SCOPES)
  scope?: string

  @ApiPropertyOptional({ description: 'Sensible: todo cambio exige la aprobación de una segunda persona (parameter:approve)' })
  @IsOptional()
  @IsBoolean()
  isSensitive?: boolean

  @ApiPropertyOptional({ description: 'Valor por defecto (opcional; sin valor de negocio sembrado)' }) @IsOptional() defaultValue?: unknown
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() minValue?: number
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() maxValue?: number
  @ApiPropertyOptional({ description: 'Expresión regular para los tipos string' }) @IsOptional() @IsString() @MaxLength(300) pattern?: string
  @ApiPropertyOptional({ description: 'Opciones del tipo enum' })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(100, { each: true })
  options?: string[]
}

export class UpdateParameterDefinitionRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) name?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) description?: string
  @ApiPropertyOptional({ description: 'null quita el valor por defecto' }) @IsOptional() defaultValue?: unknown
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean
  @ApiPropertyOptional({ description: 'Solo mientras el parámetro no tenga valores' }) @IsOptional() @IsBoolean() isSensitive?: boolean
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() minValue?: number
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() maxValue?: number
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) pattern?: string
  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(100, { each: true })
  options?: string[]
}

export class ParameterDefinitionQueryRequestDto {
  @ApiPropertyOptional({ description: 'Texto en código o nombre' }) @IsOptional() @IsString() @MaxLength(100) q?: string
  @ApiPropertyOptional({ enum: PARAMETER_SCOPES }) @IsOptional() @IsIn(PARAMETER_SCOPES) scope?: string
  @ApiPropertyOptional({ enum: PARAMETER_VALUE_TYPES }) @IsOptional() @IsIn(PARAMETER_VALUE_TYPES) valueType?: string
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() sensitive?: boolean
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() active?: boolean
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number
  @ApiPropertyOptional({ default: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(MAX_PARAMETER_PAGE_SIZE) limit?: number
}

export class SetParameterValueRequestDto {
  @ApiProperty({ description: 'Valor según el tipo del parámetro' }) @IsDefined() value: unknown
  @ApiPropertyOptional({ description: 'Sede (solo parámetros de alcance facility); omitido = valor del hospital' })
  @IsOptional()
  @IsUUID()
  facilityId?: string

  @ApiProperty({ description: 'Motivo del cambio (obligatorio)' }) @IsString() @IsNotEmpty() @MaxLength(500) reason: string
  @ApiPropertyOptional({ description: 'Vigencia desde (por defecto, ahora); no puede ser anterior a ahora ni a la del valor previo' })
  @IsOptional()
  @IsDateString()
  effectiveFrom?: string
}

export class ParameterValuesQueryRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() facilityId?: string
  @ApiPropertyOptional({ description: 'true: solo los valores del hospital (sin sede)' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  hospitalOnly?: boolean
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number
  @ApiPropertyOptional({ default: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(MAX_PARAMETER_PAGE_SIZE) limit?: number
}

export class EffectiveParameterQueryRequestDto {
  @ApiPropertyOptional({ description: 'Código del parámetro; sin código se devuelven todos los activos' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  code?: string

  @ApiPropertyOptional({ description: 'Sede a resolver (por defecto, la del token)' }) @IsOptional() @IsUUID() facilityId?: string
}

export class CreateParameterChangeRequestDto extends SetParameterValueRequestDto {}

export class ParameterChangeRequestQueryDto {
  @ApiPropertyOptional({ enum: PARAMETER_REQUEST_STATUSES }) @IsOptional() @IsIn(PARAMETER_REQUEST_STATUSES) status?: string
  @ApiPropertyOptional() @IsOptional() @IsUUID() definitionId?: string
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number
  @ApiPropertyOptional({ default: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(MAX_PARAMETER_PAGE_SIZE) limit?: number
}

export class ApproveParameterChangeRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string
}

export class RejectParameterChangeRequestDto {
  @ApiProperty({ description: 'Motivo del rechazo (obligatorio)' }) @IsString() @IsNotEmpty() @MaxLength(500) note: string
}

export class HospitalProfileRequestDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) legalName: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) tradeName?: string
  @ApiProperty({ example: '900123456-7', description: 'NIT con dígito de verificación DIAN' })
  @IsString()
  @Matches(/^[\d.\s]{6,20}(-\d)?$/, { message: 'El NIT solo puede contener dígitos y el dígito de verificación tras un guion' })
  nit: string

  @ApiPropertyOptional({ description: 'Dígito de verificación, si no viene en el NIT' })
  @IsOptional()
  @Matches(/^\d$/, { message: 'El dígito de verificación debe ser un solo dígito' })
  verificationDigit?: string

  @ApiProperty({ example: '110010000101', description: 'Código de habilitación REPS (10 a 12 dígitos)' })
  @IsString()
  @Matches(/^\d{10,12}$/, { message: 'El código REPS debe tener entre 10 y 12 dígitos' })
  repsCode: string

  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) legalRepresentative: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(300) address: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) city?: string
  @ApiProperty()
  @IsString()
  @Matches(/^[0-9+() -]{7,20}$/, { message: 'Teléfono inválido (7 a 20 caracteres: dígitos, +, paréntesis, espacios o guion)' })
  phone: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: 'Correo electrónico inválido' })
  email?: string

  @ApiProperty({ example: 'America/Bogota', description: 'Zona horaria IANA' }) @IsString() @MaxLength(64) timezone: string
  @ApiPropertyOptional({ description: 'Motivo del cambio (obligatorio al modificar un perfil ya registrado)' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string
}

export class ApplyParameterCatalogRequestDto {
  @ApiPropertyOptional({ type: [String], description: 'Códigos de la plantilla a crear; sin ellos se crean todos los que falten' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsString({ each: true })
  codes?: string[]
}
