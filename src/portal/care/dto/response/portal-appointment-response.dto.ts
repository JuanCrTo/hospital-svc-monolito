import { ApiProperty } from '@nestjs/swagger'
import { AppointmentResponseDto } from 'src/appointment/dto/response/appointment-response.dto'

export class PortalAppointmentResponseDto extends AppointmentResponseDto {
  @ApiProperty({ example: 'Dra. Laura Gómez', nullable: true })
  providerName: string | null

  @ApiProperty({ format: 'uuid', nullable: true, description: 'Perfil del directorio (para consultar sus cupos al reprogramar)' })
  providerProfileId: string | null

  @ApiProperty({ example: 'Sede Norte', nullable: true })
  facilityName: string | null

  @ApiProperty({ example: 'America/Bogota', nullable: true, description: 'Zona horaria IANA de la sede de la cita' })
  facilityTimezone: string | null

  @ApiProperty({ example: true, description: 'Se puede cancelar desde el portal' })
  canCancel: boolean

  @ApiProperty({ example: true, description: 'Se puede reprogramar desde el portal' })
  canReschedule: boolean
}
