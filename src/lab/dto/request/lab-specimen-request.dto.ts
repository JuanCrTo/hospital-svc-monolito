import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsISO8601, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator'
import { LAB_REJECTION_REASONS, LAB_SPECIMEN_STATUSES, LabRejectionReason, LabSpecimenStatus } from '../../constants/lab.constants'

export class CreateLabSpecimenRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Orden clínica de laboratorio' })
  @IsUUID()
  orderId: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Examen del catálogo; si se omite se busca por el código de la orden' })
  @IsOptional()
  @IsUUID()
  testId?: string

  @ApiPropertyOptional({ example: 'Paciente en ayuno de 10 h' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string
}

export class CollectLabSpecimenRequestDto {
  @ApiPropertyOptional({ description: 'ISO 8601; por defecto ahora' })
  @IsOptional()
  @IsISO8601()
  collectedAt?: string
}

export class RejectLabSpecimenRequestDto {
  @ApiProperty({ enum: LAB_REJECTION_REASONS })
  @IsIn(LAB_REJECTION_REASONS)
  reason: LabRejectionReason

  @ApiPropertyOptional({ description: 'Obligatorio cuando reason = otro' })
  @ValidateIf(o => o.reason === 'otro' || o.notes !== undefined)
  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  notes?: string
}

export class LabSpecimenQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  orderId?: string

  @ApiPropertyOptional({ enum: LAB_SPECIMEN_STATUSES })
  @IsOptional()
  @IsIn(LAB_SPECIMEN_STATUSES)
  status?: LabSpecimenStatus
}
