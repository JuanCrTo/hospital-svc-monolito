import { Body, Controller, HttpCode, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { NotificationService } from './notification.service'
import { SendNotificationRequestDto } from './dto/request/send-notification-request.dto'
import { NotificationResponseDto } from './dto/response/notification-response.dto'

/** Envío manual de notificaciones a pacientes por parte del personal. */
@ApiTags('Notificaciones')
@ApiBearerAuth('JWT-auth')
@Controller('notifications')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('notification:write')
  @ApiOperation({ summary: 'Enviar una notificación in-app a un paciente' })
  @ApiBody({ type: SendNotificationRequestDto })
  @ApiStandardResponse(NotificationResponseDto, 201)
  @ApiStandardError()
  async send(@CurrentUser() ctx: AuthContext, @Body() dto: SendNotificationRequestDto): Promise<NotificationResponseDto> {
    return this.notificationService.sendFromStaff(dto, ctx.tenantId)
  }
}
