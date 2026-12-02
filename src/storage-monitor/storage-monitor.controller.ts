import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { AuthenticatedOnly } from 'src/decorators/request/authenticated-only.decorator'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { PlatformAdminGuard } from 'src/iam/platform-admin.guard'
import { RunStorageMonitorRequestDto } from './dto/run-storage-monitor-request.dto'
import { StorageMonitorRunDto, StorageMonitorStatusDto } from './dto/storage-monitor-response.dto'
import { StorageMonitorService } from './storage-monitor.service'

/** Plataforma › Almacenamiento: uso y cuota del proveedor de archivos, totales por hospital y huérfanos. */
@ApiTags('Platform Storage')
@ApiBearerAuth('JWT-auth')
@AuthenticatedOnly()
@UseGuards(PlatformAdminGuard)
@Controller('platform/storage')
export class StorageMonitorController {
  constructor(private readonly storageMonitorService: StorageMonitorService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Latest storage report and recent history (platform administrator)' })
  @ApiStandardResponse(StorageMonitorStatusDto, 200)
  @ApiStandardError()
  async status(): Promise<StorageMonitorStatusDto> {
    const history = await this.storageMonitorService.history(30)
    return { latest: history[0] ?? null, history }
  }

  @Post('run')
  @HttpCode(200)
  @ApiOperation({ summary: 'Run the storage check now (read-only on the provider)' })
  @ApiStandardResponse(StorageMonitorRunDto, 200)
  @ApiStandardError()
  run(@CurrentUser() ctx: AuthContext, @Body() dto: RunStorageMonitorRequestDto): Promise<StorageMonitorRunDto> {
    return this.storageMonitorService.run({ trigger: 'manual', checkOrphans: dto.checkOrphans !== false, requestedBy: ctx.userId })
  }
}
