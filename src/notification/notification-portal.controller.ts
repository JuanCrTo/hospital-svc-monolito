import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common'
import { ApiOperation } from '@nestjs/swagger'
import { DataSource } from 'typeorm'
import { loadHiddenPortalDocumentIds } from 'src/clinical/confidentiality/clinical-confidentiality'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { NotificationService } from './notification.service'
import { NotificationQueryRequestDto } from './dto/request/notification-query-request.dto'
import {
  MarkAllReadResponseDto,
  NotificationPageResponseDto,
  NotificationResponseDto,
  UnreadCountResponseDto
} from './dto/response/notification-response.dto'

@PatientPortalEndpoint()
@Controller('portal/notifications')
export class NotificationPortalController {
  constructor(
    private readonly notificationService: NotificationService,
    private readonly dataSource: DataSource
  ) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Listar mis notificaciones (paginado)' })
  @ApiStandardResponse(NotificationPageResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentPatient() patient: PatientContext, @Query() query: NotificationQueryRequestDto): Promise<NotificationPageResponseDto> {
    return this.notificationService.listForUser(patient.userId, patient.tenantId, {
      unreadOnly: query.unreadOnly,
      type: query.type,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
      hiddenDocumentIds: await this.hiddenDocumentIds(patient)
    })
  }

  @Get('unread-count')
  @HttpCode(200)
  @ApiOperation({ summary: 'Número de notificaciones no leídas' })
  @ApiStandardResponse(UnreadCountResponseDto, 200)
  @ApiStandardError()
  async unreadCount(@CurrentPatient() patient: PatientContext): Promise<UnreadCountResponseDto> {
    return { unreadCount: await this.notificationService.countUnread(patient.userId, patient.tenantId, await this.hiddenDocumentIds(patient)) }
  }

  @Patch('read-all')
  @HttpCode(200)
  @ApiOperation({ summary: 'Marcar todas mis notificaciones como leídas' })
  @ApiStandardResponse(MarkAllReadResponseDto, 200)
  @ApiStandardError()
  async markAllRead(@CurrentPatient() patient: PatientContext): Promise<MarkAllReadResponseDto> {
    return { updated: await this.notificationService.markAllRead(patient.userId, patient.tenantId) }
  }

  @Patch(':id/read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Marcar una notificación como leída' })
  @ApiStandardResponse(NotificationResponseDto, 200)
  @ApiStandardError()
  async markRead(@CurrentPatient() patient: PatientContext, @Param('id', ParseUUIDPipe) id: string): Promise<NotificationResponseDto> {
    return this.notificationService.markRead(id, patient.userId, patient.tenantId)
  }

  private hiddenDocumentIds(patient: PatientContext): Promise<string[]> {
    return loadHiddenPortalDocumentIds(this.dataSource.manager, patient.tenantId, patient.patientId)
  }
}
