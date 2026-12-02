import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator'

export class ApproveAuthorizationRequestDto {
  @ApiProperty({ example: 'EPS-AUT-778899', maxLength: 60, description: 'Código emitido por la EPS/aseguradora' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(60)
  authorizationCode: string

  @ApiProperty({ example: '2026-11-14' })
  @IsDateString({ strict: true })
  validFrom: string

  @ApiProperty({ example: '2027-02-14' })
  @IsDateString({ strict: true })
  validTo: string

  @ApiPropertyOptional({ example: 1, description: 'Cantidad autorizada (por defecto la solicitada)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  approvedQuantity?: number

  @ApiPropertyOptional({ example: 'Presentar documento de identidad el día del servicio', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string
}

export class RejectAuthorizationRequestDto {
  @ApiProperty({ example: 'Servicio no incluido en el plan de beneficios', maxLength: 1000 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(1000)
  reason: string
}

export class CancelAuthorizationRequestDto {
  @ApiPropertyOptional({ example: 'Ya no requiero el servicio', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string
}
