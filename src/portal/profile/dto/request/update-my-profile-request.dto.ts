import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsNotEmpty, IsOptional, IsString, IsStrongPassword, MaxLength } from 'class-validator'
import { PatientContactRequestDto } from 'src/patient/dto/request/patient-contact-request.dto'

/**
 * El paciente solo puede actualizar sus datos de ubicación. Los datos de identidad
 * (documento, nombres, fecha de nacimiento) los corrige el personal de admisiones.
 */
export class UpdateMyProfileRequestDto {
  @ApiPropertyOptional({ example: 'Carrera 7 # 72-41, Bogotá', maxLength: 500 })
  @IsOptional()
  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  location?: string
}

export class AddMyContactRequestDto extends PatientContactRequestDto {}

export class ChangeMyPasswordRequestDto {
  @ApiProperty({ example: 'Actual#2026' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(128)
  currentPassword: string

  @ApiProperty({ example: 'Nueva#2026', description: 'Mínimo 8 caracteres con mayúscula, minúscula, número y símbolo' })
  @IsString()
  @IsStrongPassword(
    { minLength: 8, minUppercase: 1, minLowercase: 1, minNumbers: 1, minSymbols: 1 },
    { message: 'Password must be at least 8 characters long and contain uppercase, lowercase, number and symbol' }
  )
  @MaxLength(128)
  newPassword: string
}
