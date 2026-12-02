import { ApiProperty } from '@nestjs/swagger'
import { PatientContactResponseDto, PatientResponseDto } from 'src/patient/dto/response/patient-response.dto'

export class PortalProfileResponseDto {
  @ApiProperty({ example: 'paciente@example.com' })
  email: string

  @ApiProperty({ type: PatientResponseDto })
  patient: PatientResponseDto
}

export class PortalContactResponseDto extends PatientContactResponseDto {}
