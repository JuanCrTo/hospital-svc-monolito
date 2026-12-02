import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator'
import { ROOM_STATUSES, ROOM_TYPES, RoomStatus, RoomType } from '../../constants/room.constants'

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export class CreateRoomRequestDto {
  @ApiProperty({ example: 'C-101', description: 'Código único por sede (se guarda en mayúsculas)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  code: string

  @ApiProperty({ example: 'Consultorio 101' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string

  @ApiProperty({ enum: ROOM_TYPES })
  @IsIn(ROOM_TYPES)
  roomType: RoomType

  @ApiPropertyOptional({ format: 'uuid', description: 'Departamento de la misma sede' })
  @IsOptional()
  @IsUUID()
  departmentId?: string

  @ApiPropertyOptional({ example: '1' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  floor?: string

  @ApiPropertyOptional({ example: 'Torre A, ala norte' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  location?: string

  @ApiPropertyOptional({ default: 1, description: 'Personas que caben (informativo: la agenda no cruza citas en un consultorio)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  capacity?: number

  @ApiPropertyOptional({ type: [String], example: ['Camilla', 'Tensiómetro'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  equipment?: string[]

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isAccessible?: boolean

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  accessibilityNotes?: string
}

export class UpdateRoomRequestDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string

  @ApiPropertyOptional({ enum: ROOM_TYPES })
  @IsOptional()
  @IsIn(ROOM_TYPES)
  roomType?: RoomType

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsUUID()
  departmentId?: string | null

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(20)
  floor?: string | null

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(200)
  location?: string | null

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  capacity?: number

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  equipment?: string[]

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isAccessible?: boolean

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(300)
  accessibilityNotes?: string | null
}

export class ChangeRoomStatusRequestDto {
  @ApiProperty({ enum: ROOM_STATUSES })
  @IsIn(ROOM_STATUSES)
  status: RoomStatus

  @ApiProperty({ description: 'Motivo obligatorio del cambio' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason: string

  @ApiPropertyOptional({ description: 'Solo en mantenimiento: fecha prevista de reapertura (informativa)' })
  @IsOptional()
  @IsISO8601()
  until?: string
}

export class RoomQueryRequestDto {
  @ApiPropertyOptional({ enum: ROOM_TYPES })
  @IsOptional()
  @IsIn(ROOM_TYPES)
  roomType?: RoomType

  @ApiPropertyOptional({ enum: ROOM_STATUSES })
  @IsOptional()
  @IsIn(ROOM_STATUSES)
  status?: RoomStatus

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  departmentId?: string

  @ApiPropertyOptional({ description: 'Código o nombre' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string

  @ApiPropertyOptional({ description: 'Solo consultorios activos y libres de citas en este instante (ISO)' })
  @IsOptional()
  @IsISO8601()
  availableAt?: string

  @ApiPropertyOptional({ default: 30, description: 'Duración a verificar con availableAt' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(480)
  durationMinutes?: number
}

export class RoomRangeQueryRequestDto {
  @ApiPropertyOptional({ example: '2026-11-20', description: 'Fecha local de la sede; por defecto, hoy' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'from must use YYYY-MM-DD format' })
  from?: string

  @ApiPropertyOptional({ example: '2026-11-26', description: 'Fecha local de la sede; por defecto, from + 6 días' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'to must use YYYY-MM-DD format' })
  to?: string
}

export class RoomUtilizationQueryRequestDto extends RoomRangeQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  roomId?: string

  @ApiPropertyOptional({ enum: ROOM_TYPES })
  @IsOptional()
  @IsIn(ROOM_TYPES)
  roomType?: RoomType
}
