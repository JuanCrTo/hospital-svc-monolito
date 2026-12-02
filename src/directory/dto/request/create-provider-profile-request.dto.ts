import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUrl, IsUUID, Max, MaxLength, Min } from 'class-validator'
import { PROVIDER_PROFILE_STATUSES, ProviderProfileStatus } from '../../constants/directory.constants'

export class CreateProviderProfileRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Usuario del profesional (miembro activo del tenant)' })
  @IsUUID()
  userId: string

  @ApiProperty({ example: 'Dra. Laura Gómez', maxLength: 200 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  displayName: string

  @ApiProperty({ example: 'Médica especialista en cardiología', maxLength: 120 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(120)
  professionalTitle: string

  @ApiPropertyOptional({ example: 'RM-123456', maxLength: 60, description: 'Registro médico / tarjeta profesional' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  licenseNumber?: string

  @ApiPropertyOptional({ example: 'Más de 10 años de experiencia en cardiología clínica.', maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  bio?: string

  @ApiPropertyOptional({ example: 10, minimum: 0, maximum: 80 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(80)
  yearsOfExperience?: number

  @ApiPropertyOptional({ example: 'Español, Inglés', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  languages?: string

  @ApiPropertyOptional({ example: 'https://cdn.example.com/doctors/laura.jpg', maxLength: 500 })
  @IsOptional()
  @IsUrl({ require_protocol: true })
  @MaxLength(500)
  photoUrl?: string

  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @IsBoolean()
  acceptsOnlineBooking?: boolean

  @ApiPropertyOptional({ enum: PROVIDER_PROFILE_STATUSES, default: 'active' })
  @IsOptional()
  @IsIn(PROVIDER_PROFILE_STATUSES)
  status?: ProviderProfileStatus

  @ApiProperty({ type: [String], format: 'uuid', description: 'Especialidades del profesional' })
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('all', { each: true })
  specialtyIds: string[]
}
