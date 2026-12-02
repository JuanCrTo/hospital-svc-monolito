import { ApiProperty, ApiPropertyOptional, PartialType, OmitType } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested
} from 'class-validator'
import { LAB_RANGE_SEXES, LAB_SECTIONS, LAB_SPECIMEN_TYPES, LabRangeSex, LabSection, LabSpecimenType } from '../../constants/lab.constants'

export class LabReferenceRangeRequestDto {
  @ApiPropertyOptional({ enum: LAB_RANGE_SEXES, description: 'Vacío = aplica a ambos sexos' })
  @IsOptional()
  @IsIn(LAB_RANGE_SEXES)
  sex?: LabRangeSex

  @ApiPropertyOptional({ example: 18 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(150)
  ageMinYears?: number

  @ApiPropertyOptional({ example: 120 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(150)
  ageMaxYears?: number

  @ApiPropertyOptional({ example: 12 })
  @IsOptional()
  @IsNumber()
  minValue?: number

  @ApiPropertyOptional({ example: 16 })
  @IsOptional()
  @IsNumber()
  maxValue?: number

  @ApiPropertyOptional({ example: 7 })
  @IsOptional()
  @IsNumber()
  criticalLow?: number

  @ApiPropertyOptional({ example: 20 })
  @IsOptional()
  @IsNumber()
  criticalHigh?: number
}

export class CreateLabAnalyteRequestDto {
  @ApiProperty({ example: 'HGB' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(40)
  code: string

  @ApiProperty({ example: 'Hemoglobina' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  name: string

  @ApiPropertyOptional({ example: 'g/dL' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  unit?: string

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number

  @ApiPropertyOptional({ type: [LabReferenceRangeRequestDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => LabReferenceRangeRequestDto)
  ranges?: LabReferenceRangeRequestDto[]
}

/** Reemplaza datos del analito; si se envía `ranges` sustituye todos los rangos. */
export class UpdateLabAnalyteRequestDto extends PartialType(OmitType(CreateLabAnalyteRequestDto, ['code'] as const)) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean
}

export class CreateLabTestRequestDto {
  @ApiProperty({ example: '902210', description: 'Código CUPS o interno (único por tenant)' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(40)
  code: string

  @ApiProperty({ example: 'Hemograma IV' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  name: string

  @ApiProperty({ enum: LAB_SECTIONS })
  @IsIn(LAB_SECTIONS)
  section: LabSection

  @ApiProperty({ enum: LAB_SPECIMEN_TYPES })
  @IsIn(LAB_SPECIMEN_TYPES)
  specimenType: LabSpecimenType

  @ApiPropertyOptional({ example: 'Tubo tapa lila (EDTA)' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  container?: string

  @ApiPropertyOptional({ example: 3 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  volumeMl?: number

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  fastingRequired?: boolean

  @ApiProperty({ example: 4, description: 'Tiempo de entrega objetivo (horas)' })
  @IsInt()
  @Min(1)
  @Max(2160)
  tatHours: number

  @ApiPropertyOptional({ type: [CreateLabAnalyteRequestDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreateLabAnalyteRequestDto)
  analytes?: CreateLabAnalyteRequestDto[]
}

export class UpdateLabTestRequestDto extends PartialType(OmitType(CreateLabTestRequestDto, ['code', 'analytes'] as const)) {}

export class UpdateLabTestStatusRequestDto {
  @ApiProperty()
  @IsBoolean()
  isActive: boolean
}

export class LabCatalogQueryRequestDto {
  @ApiPropertyOptional({ enum: LAB_SECTIONS })
  @IsOptional()
  @IsIn(LAB_SECTIONS)
  section?: LabSection

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  active?: boolean

  @ApiPropertyOptional({ description: 'Busca por código o nombre' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string
}
