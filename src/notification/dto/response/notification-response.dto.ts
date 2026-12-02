import { ApiProperty } from '@nestjs/swagger'
import { PaginationMetaDto } from 'src/common/dto/paginated-response.dto'
import { NOTIFICATION_PRIORITIES, NOTIFICATION_TYPES } from '../../constants/notification.constants'

export class NotificationResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ enum: NOTIFICATION_TYPES })
  type: string

  @ApiProperty({ example: 'Factura emitida' })
  title: string

  @ApiProperty({ example: 'Se emitió la factura FAC-2026-000001 por $120.000' })
  body: string

  @ApiProperty({ nullable: true, example: '/portal/billing/invoices/0b6c…' })
  link: string | null

  @ApiProperty({ enum: NOTIFICATION_PRIORITIES })
  priority: string

  @ApiProperty({ nullable: true, example: 'invoice' })
  resourceType: string | null

  @ApiProperty({ nullable: true, format: 'uuid' })
  resourceId: string | null

  @ApiProperty({ nullable: true, type: 'object', additionalProperties: true })
  data: Record<string, unknown> | null

  @ApiProperty({ example: false })
  isRead: boolean

  @ApiProperty({ nullable: true })
  readAt: Date | null

  @ApiProperty()
  createdAt: Date
}

export class NotificationPageResponseDto {
  @ApiProperty({ type: [NotificationResponseDto] })
  items: NotificationResponseDto[]

  @ApiProperty({ type: PaginationMetaDto })
  meta: PaginationMetaDto

  @ApiProperty({ example: 3 })
  unreadCount: number
}

export class UnreadCountResponseDto {
  @ApiProperty({ example: 3 })
  unreadCount: number
}

export class MarkAllReadResponseDto {
  @ApiProperty({ example: 5 })
  updated: number
}
