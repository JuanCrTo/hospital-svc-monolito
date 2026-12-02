import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsDateString, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator'

export class AcceptReferralRequestDto {
  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string
}

export class RejectReferralRequestDto {
  @ApiProperty({ maxLength: 1000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string
}

export class CancelReferralRequestDto {
  @ApiProperty({ maxLength: 1000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string
}

export class CounterReferenceRequestDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(20000)
  findings: string

  @ApiProperty({ description: 'Conducta seguida' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(20000)
  conduct: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  recommendations?: string

  @ApiPropertyOptional({ description: 'Fecha de la contrarreferencia (por defecto ahora)' })
  @IsOptional()
  @IsDateString()
  respondedAt?: string

  @ApiProperty({ maxLength: 200 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  professionalName: string

  @ApiPropertyOptional({ maxLength: 40, description: 'Registro profesional (RETHUS)' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  professionalRegistration?: string
}
