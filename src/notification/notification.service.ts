import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { IsNull, Repository } from 'typeorm'
import { PortalPatientService } from 'src/portal/core/services/portal-patient.service'
import { Notification } from './model/notification.entity'
import { NotificationFilters, NotifyPatientInput, NotifyUserInput } from './interfaces/notification.interface'
import { NotificationPageResponseDto, NotificationResponseDto } from './dto/response/notification-response.dto'
import { SendNotificationRequestDto } from './dto/request/send-notification-request.dto'
import { mapNotificationToDto } from './mapper/notification-response.mapper'

/** Excluye avisos de documentos ocultos del portal (atenciones confidenciales). */
const HIDDEN_DOCUMENTS_SQL = (alias: string) =>
  `NOT (${alias}.resource_type = 'patient_document' AND ${alias}.resource_id IN (:...hiddenDocumentIds))`

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name)

  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    private readonly portalPatientService: PortalPatientService
  ) {}

  async notifyUser(input: NotifyUserInput): Promise<NotificationResponseDto> {
    const saved = await this.notificationRepository.save(
      this.notificationRepository.create({
        tenantId: input.tenantId,
        recipientUserId: input.recipientUserId,
        patientId: input.patientId ?? null,
        type: input.type,
        title: input.title,
        body: input.body,
        link: input.link ?? null,
        priority: input.priority ?? 'normal',
        resourceType: input.resourceType ?? null,
        resourceId: input.resourceId ?? null,
        data: input.data ?? null,
        readAt: null
      })
    )
    return mapNotificationToDto(saved)
  }

  /** Notifica al usuario del portal asociado al paciente. Devuelve null si el paciente no tiene cuenta. */
  async notifyPatient(input: NotifyPatientInput): Promise<NotificationResponseDto | null> {
    const userId = await this.portalPatientService.findUserIdByPatient(input.patientId, input.tenantId)
    if (!userId) return null
    return this.notifyUser({ ...input, recipientUserId: userId })
  }

  /** Variante best-effort: nunca rompe el flujo de negocio que la invoca. */
  async notifyPatientSafely(input: NotifyPatientInput): Promise<void> {
    try {
      await this.notifyPatient(input)
    } catch (error) {
      this.logger.warn(`Notification for patient ${input.patientId} not delivered: ${(error as Error).message}`)
    }
  }

  async sendFromStaff(dto: SendNotificationRequestDto, tenantId: string): Promise<NotificationResponseDto> {
    await this.portalPatientService.assertPatientExists(dto.patientId, tenantId)
    const notification = await this.notifyPatient({
      tenantId,
      patientId: dto.patientId,
      type: dto.type ?? 'general',
      title: dto.title,
      body: dto.body,
      link: dto.link ?? null,
      priority: dto.priority ?? 'normal'
    })
    if (!notification) throw new BadRequestException('The patient does not have a portal account')
    return notification
  }

  async listForUser(userId: string, tenantId: string, filters: NotificationFilters): Promise<NotificationPageResponseDto> {
    const query = this.notificationRepository
      .createQueryBuilder('notification')
      .where('notification.tenant_id = :tenantId', { tenantId })
      .andWhere('notification.recipient_user_id = :userId', { userId })

    if (filters.unreadOnly) query.andWhere('notification.read_at IS NULL')
    if (filters.type) query.andWhere('notification.type = :type', { type: filters.type })
    if (filters.hiddenDocumentIds?.length) {
      query.andWhere(HIDDEN_DOCUMENTS_SQL('notification'), { hiddenDocumentIds: filters.hiddenDocumentIds })
    }

    const [items, total] = await query.orderBy('notification.created_at', 'DESC').skip(filters.offset).take(filters.limit).getManyAndCount()
    const unreadCount = await this.countUnread(userId, tenantId, filters.hiddenDocumentIds)

    return {
      items: items.map(mapNotificationToDto),
      meta: { total, limit: filters.limit, offset: filters.offset },
      unreadCount
    }
  }

  async countUnread(userId: string, tenantId: string, hiddenDocumentIds: string[] = []): Promise<number> {
    if (hiddenDocumentIds.length === 0) return this.notificationRepository.count({ where: { tenantId, recipientUserId: userId, readAt: IsNull() } })
    return this.notificationRepository
      .createQueryBuilder('notification')
      .where('notification.tenant_id = :tenantId', { tenantId })
      .andWhere('notification.recipient_user_id = :userId', { userId })
      .andWhere('notification.read_at IS NULL')
      .andWhere(HIDDEN_DOCUMENTS_SQL('notification'), { hiddenDocumentIds })
      .getCount()
  }

  async markRead(id: string, userId: string, tenantId: string): Promise<NotificationResponseDto> {
    const notification = await this.notificationRepository.findOne({ where: { id, tenantId, recipientUserId: userId } })
    if (!notification) throw new NotFoundException('Notification not found')
    if (!notification.readAt) {
      notification.readAt = new Date()
      await this.notificationRepository.save(notification)
    }
    return mapNotificationToDto(notification)
  }

  async markAllRead(userId: string, tenantId: string): Promise<number> {
    const result = await this.notificationRepository.update({ tenantId, recipientUserId: userId, readAt: IsNull() }, { readAt: new Date() })
    return result.affected ?? 0
  }
}
