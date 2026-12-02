import { NotificationResponseDto } from '../dto/response/notification-response.dto'
import { Notification } from '../model/notification.entity'

export function mapNotificationToDto(notification: Notification): NotificationResponseDto {
  return {
    id: notification.id,
    type: notification.type,
    title: notification.title,
    body: notification.body,
    link: notification.link,
    priority: notification.priority,
    resourceType: notification.resourceType,
    resourceId: notification.resourceId,
    data: notification.data,
    isRead: notification.readAt !== null,
    readAt: notification.readAt,
    createdAt: notification.createdAt
  }
}
