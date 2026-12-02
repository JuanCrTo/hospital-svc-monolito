import { ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsBoolean, IsIn, IsOptional } from 'class-validator'
import { PaginationQueryDto } from 'src/common/dto/pagination-query.dto'
import { NOTIFICATION_TYPES, NotificationType } from '../../constants/notification.constants'

export class NotificationQueryRequestDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: false, description: 'Solo notificaciones no leídas' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  unreadOnly?: boolean

  @ApiPropertyOptional({ enum: NOTIFICATION_TYPES })
  @IsOptional()
  @IsIn(NOTIFICATION_TYPES)
  type?: NotificationType
}
