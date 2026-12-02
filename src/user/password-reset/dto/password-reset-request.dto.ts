import { ApiProperty } from '@nestjs/swagger'
import { IsNotEmpty, IsString, IsStrongPassword, MaxLength } from 'class-validator'

export class ConfirmPasswordResetRequestDto {
  @ApiProperty({ description: 'Token recibido en el enlace del correo' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  token: string

  @ApiProperty({ example: 'Nueva#2026x', description: 'Mínimo 8 caracteres con mayúscula, minúscula, número y símbolo' })
  @IsString()
  @IsStrongPassword(
    { minLength: 8, minUppercase: 1, minLowercase: 1, minNumbers: 1, minSymbols: 1 },
    { message: 'Password must be at least 8 characters long and contain uppercase, lowercase, number and symbol' }
  )
  @MaxLength(128)
  password: string
}

export class PasswordResetLinkResponseDto {
  @ApiProperty({ example: true })
  sent: boolean

  @ApiProperty({ description: 'Caducidad del enlace' })
  expiresAt: Date
}
