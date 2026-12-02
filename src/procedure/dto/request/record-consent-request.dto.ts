import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsISO8601, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'

export class RecordConsentRequestDto {
  @ApiProperty({ description: 'Si el consentimiento fue firmado' })
  @IsBoolean()
  signed: boolean

  @ApiProperty({ example: 'María Pérez', description: 'Quién firma (paciente o representante)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  signedBy: string

  @ApiPropertyOptional({ example: 'paciente' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  signerRelationship?: string

  @ApiProperty({ example: '2026-11-20T13:30:00-05:00' })
  @IsISO8601()
  signedAt: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Documento escaneado del mismo paciente (patient_documents)' })
  @IsOptional()
  @IsUUID()
  documentId?: string
}
