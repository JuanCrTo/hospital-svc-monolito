import { RoomDetailResponseDto, RoomResponseDto, RoomStatusHistoryResponseDto } from '../dto/response/room-response.dto'
import { RoomStatusHistory } from '../model/room-status-history.entity'
import { Room } from '../model/room.entity'

export function mapRoomToDto(room: Room): RoomResponseDto {
  return {
    id: room.id,
    facilityId: room.facilityId,
    departmentId: room.departmentId,
    code: room.code,
    name: room.name,
    roomType: room.roomType,
    floor: room.floor,
    location: room.location,
    capacity: room.capacity,
    equipment: room.equipment ?? [],
    isAccessible: room.isAccessible,
    accessibilityNotes: room.accessibilityNotes,
    status: room.status,
    statusReason: room.statusReason,
    statusUntil: room.statusUntil,
    statusChangedAt: room.statusChangedAt,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt
  }
}

export function mapRoomDetail(room: Room, schedules: RoomDetailResponseDto['schedules'], upcomingAppointments: RoomDetailResponseDto['upcomingAppointments']): RoomDetailResponseDto {
  return { ...mapRoomToDto(room), schedules, upcomingAppointments }
}

export function mapStatusHistory(row: RoomStatusHistory): RoomStatusHistoryResponseDto {
  return { id: row.id, fromStatus: row.fromStatus, toStatus: row.toStatus, reason: row.reason, validUntil: row.validUntil, changedBy: row.changedBy, changedAt: row.changedAt }
}
