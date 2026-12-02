import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested
} from 'class-validator'
import {
  FLAG_SCOPES,
  FlagScope,
  MAX_PAGE_SIZE,
  MAX_SCHEDULE_SLOTS,
  PLATFORM_MODULES,
  PlatformModule,
  SERVICE_STATUSES,
  SERVICE_TYPES,
  ServiceStatus,
  ServiceType
} from '../../constants/service-config.constants'

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const REPS = /^[0-9A-Za-z-]{3,20}$/

export class ScheduleSlotRequestDto {
  @ApiProperty({ minimum: 0, maximum: 6, description: '0 = domingo … 6 = sábado' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  weekday: number

  @ApiProperty({ example: '07:00' })
  @Matches(TIME, { message: 'opensAt debe tener formato HH:MM (24 h)' })
  opensAt: string

  @ApiProperty({ example: '17:00' })
  @Matches(TIME, { message: 'closesAt debe tener formato HH:MM (24 h)' })
  closesAt: string
}

export class SetScheduleRequestDto {
  @ApiProperty({ type: [ScheduleSlotRequestDto], description: 'Reemplaza todo el horario del servicio; lista vacía = sin horario definido' })
  @IsArray()
  @ArrayMaxSize(MAX_SCHEDULE_SLOTS)
  @ValidateNested({ each: true })
  @Type(() => ScheduleSlotRequestDto)
  slots: ScheduleSlotRequestDto[]

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string
}

export class CreateServiceRequestDto {
  @ApiProperty({ enum: SERVICE_TYPES })
  @IsIn(SERVICE_TYPES)
  serviceType: ServiceType

  @ApiProperty({ example: 'Consulta externa' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string

  @ApiPropertyOptional({ example: '110010123401', description: 'Código de habilitación REPS (único por sede)' })
  @IsOptional()
  @Matches(REPS, { message: 'repsCode debe tener 3 a 20 caracteres alfanuméricos o guiones' })
  repsCode?: string

  @ApiPropertyOptional({ description: 'Capacidad (cupos, camas o puestos); 0 o más' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  capacity?: number

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requiresAuthorization?: boolean

  @ApiPropertyOptional({ enum: PLATFORM_MODULES, description: 'Módulo de la plataforma que respalda el servicio' })
  @IsOptional()
  @IsIn(PLATFORM_MODULES)
  platformModule?: PlatformModule

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string

  @ApiPropertyOptional({ type: [ScheduleSlotRequestDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_SCHEDULE_SLOTS)
  @ValidateNested({ each: true })
  @Type(() => ScheduleSlotRequestDto)
  schedule?: ScheduleSlotRequestDto[]
}

export class UpdateServiceRequestDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name?: string

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Matches(REPS, { message: 'repsCode debe tener 3 a 20 caracteres alfanuméricos o guiones' })
  repsCode?: string | null

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  capacity?: number | null

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requiresAuthorization?: boolean

  @ApiPropertyOptional({ enum: PLATFORM_MODULES, nullable: true })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsIn(PLATFORM_MODULES)
  platformModule?: PlatformModule | null

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(500)
  notes?: string | null

  @ApiPropertyOptional({ description: 'Motivo del cambio (queda en el historial)' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string
}

export class ChangeServiceStatusRequestDto {
  @ApiProperty({ enum: SERVICE_STATUSES })
  @IsIn(SERVICE_STATUSES)
  status: ServiceStatus

  @ApiPropertyOptional({ description: 'Obligatorio al inactivar' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string
}

export class ServiceQueryRequestDto {
  @ApiPropertyOptional({ enum: SERVICE_STATUSES })
  @IsOptional()
  @IsIn(SERVICE_STATUSES)
  status?: ServiceStatus

  @ApiPropertyOptional({ enum: SERVICE_TYPES })
  @IsOptional()
  @IsIn(SERVICE_TYPES)
  serviceType?: ServiceType

  @ApiPropertyOptional({ enum: PLATFORM_MODULES })
  @IsOptional()
  @IsIn(PLATFORM_MODULES)
  platformModule?: PlatformModule

  @ApiPropertyOptional({ description: 'Nombre o código REPS' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string

  @ApiPropertyOptional({ default: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  limit?: number

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number
}

export class SetModuleFlagRequestDto {
  @ApiProperty({ enum: FLAG_SCOPES, description: 'hospital = todas las sedes; facility = solo la sede activa del token' })
  @IsIn(FLAG_SCOPES)
  scope: FlagScope

  @ApiProperty()
  @IsBoolean()
  enabled: boolean

  @ApiPropertyOptional({ description: 'Obligatorio al desactivar' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string
}

export class EffectiveModulesQueryRequestDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Sede a evaluar (por defecto, la sede activa del token)' })
  @IsOptional()
  @IsUUID()
  facilityId?: string

  @ApiPropertyOptional({ enum: PLATFORM_MODULES, description: 'Un solo módulo' })
  @IsOptional()
  @IsIn(PLATFORM_MODULES)
  module?: PlatformModule
}

export class ModuleHistoryQueryRequestDto {
  @ApiPropertyOptional({ enum: PLATFORM_MODULES })
  @IsOptional()
  @IsIn(PLATFORM_MODULES)
  module?: PlatformModule

  @ApiPropertyOptional({ default: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  limit?: number
}
