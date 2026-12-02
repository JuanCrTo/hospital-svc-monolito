import { ApiProperty } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { Equals, IsEmail, IsNotEmpty, IsString, IsStrongPassword, Matches, MaxLength, ValidateNested } from 'class-validator'
import { CreatePatientRequestDto } from 'src/patient/dto/request/create-patient-request.dto'

export class SelfRegisterRequestDto {
  @ApiProperty({ example: 'hospital-central', description: 'Slug del hospital (tenant) donde se registra el paciente' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  @Matches(/^[a-z0-9-]+$/, { message: 'hospitalSlug must contain only lowercase letters, numbers and dashes' })
  hospitalSlug: string

  @ApiProperty({ example: 'paciente@example.com' })
  @IsNotEmpty()
  @IsEmail({ allow_display_name: false, require_tld: true })
  @MaxLength(320)
  email: string

  @ApiProperty({ example: 'Clave#2026', description: 'Mínimo 8 caracteres con mayúscula, minúscula, número y símbolo' })
  @IsString()
  @IsStrongPassword(
    { minLength: 8, minUppercase: 1, minLowercase: 1, minNumbers: 1, minSymbols: 1 },
    { message: 'Password must be at least 8 characters long and contain uppercase, lowercase, number and symbol' }
  )
  @MaxLength(128)
  password: string

  @ApiProperty({ example: true, description: 'Aceptación de términos y condiciones del portal' })
  @Equals(true, { message: 'Terms and conditions must be accepted' })
  acceptTerms: boolean

  @ApiProperty({ example: true, description: 'Autorización de tratamiento de datos personales (Ley 1581 de 2012)' })
  @Equals(true, { message: 'The personal data policy must be accepted' })
  acceptDataPolicy: boolean

  @ApiProperty({ type: () => CreatePatientRequestDto })
  @ValidateNested()
  @Type(() => CreatePatientRequestDto)
  patient: CreatePatientRequestDto
}
