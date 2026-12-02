import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested
} from 'class-validator'
import { LAB_RANGE_SEXES, LAB_SECTIONS, LabRangeSex, LabSection } from '../../constants/lab.constants'

export class LabResultItemRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  analyteId: string

  @ApiProperty({ example: '11.2' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(4000)
  value: string
}

export class CaptureLabResultsRequestDto {
  @ApiPropertyOptional({ enum: LAB_RANGE_SEXES, description: 'Sexo biológico para seleccionar el rango (el paciente no lo registra)' })
  @IsOptional()
  @IsIn(LAB_RANGE_SEXES)
  sex?: LabRangeSex

  @ApiProperty({ type: [LabResultItemRequestDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => LabResultItemRequestDto)
  items: LabResultItemRequestDto[]
}

export class ValidateLabResultRequestDto {
  @ApiPropertyOptional({ example: 'Validado contra control interno' })
  @IsOptional()
  @IsString()
  @MaxLength(400)
  comment?: string
}

export class LabWorklistQueryRequestDto {
  @ApiPropertyOptional({ enum: LAB_SECTIONS })
  @IsOptional()
  @IsIn(LAB_SECTIONS)
  section?: LabSection
}

export class LabMetricsQueryRequestDto {
  @ApiProperty({ example: '2026-11-01' })
  @IsISO8601()
  from: string

  @ApiProperty({ example: '2026-11-30' })
  @IsISO8601()
  to: string
}
