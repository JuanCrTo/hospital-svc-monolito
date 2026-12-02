import { Controller, Get, HttpCode, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { LabMetricsQueryRequestDto } from '../dto/request/lab-result-request.dto'
import { LabMetricsResponseDto } from '../dto/response/lab-response.dto'
import { toLabActor } from '../services/lab-context.util'
import { LabMetricsService } from '../services/lab-metrics.service'

/** Indicadores del laboratorio. */
@ApiTags('Laboratory')
@ApiBearerAuth('JWT-auth')
@Controller('lab/metrics')
export class LabMetricsController {
  constructor(private readonly metricsService: LabMetricsService) {}

  @Get()
  @HttpCode(200)
  @RequirePermission('lab:read')
  @ApiOperation({ summary: 'Indicadores: estados, rechazo, TAT por sección y críticos' })
  @ApiStandardResponse(LabMetricsResponseDto, 200)
  @ApiStandardError()
  async metrics(@CurrentUser() ctx: AuthContext, @Query() query: LabMetricsQueryRequestDto): Promise<LabMetricsResponseDto> {
    return this.metricsService.metrics(query.from, query.to, toLabActor(ctx))
  }
}
