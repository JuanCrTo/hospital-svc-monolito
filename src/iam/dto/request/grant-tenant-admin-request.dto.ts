import { ApiProperty } from '@nestjs/swagger'
import { IsEmail, MaxLength } from 'class-validator'

export class GrantTenantAdminRequestDto {
  @ApiProperty({ example: 'admin@hospital.co', description: 'Usuario existente que será administrador del hospital' })
  @IsEmail()
  @MaxLength(320)
  email: string
}
