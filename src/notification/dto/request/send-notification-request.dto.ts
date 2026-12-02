import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'
import { NOTIFICATION_PRIORITIES, NOTIFICATION_TYPES, NotificationPriority, NotificationType } from '../../constants/notification.constants'

export class SendNotificationRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Paciente destinatario (debe tener cuenta en el portal)' })
  @IsUUID()
  patientId: string

  @ApiPropertyOptional({ enum: NOTIFICATION_TYPES, default: 'general' })
  @IsOptional()
  @IsIn(NOTIFICATION_TYPES)
  type?: NotificationType

  @ApiProperty({ example: 'Recordatorio de cita', maxLength: 200 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  title: string

  @ApiProperty({ example: 'Recuerde llegar 15 minutos antes de su cita.', maxLength: 2000 })
  @IsNotEmpty()
  @IsString()
  @MaxLength(2000)
  body: string

  @ApiPropertyOptional({ example: '/portal/appointments', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  link?: string

  @ApiPropertyOptional({ enum: NOTIFICATION_PRIORITIES, default: 'normal' })
  @IsOptional()
  @IsIn(NOTIFICATION_PRIORITIES)
  priority?: NotificationPriority
}
