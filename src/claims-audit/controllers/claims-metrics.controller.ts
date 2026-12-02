import { Controller, Get, HttpCode, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { ClaimsMetricsQueryRequestDto } from '../dto/request/claims-metrics-request.dto'
import { ClaimsMetricsResponseDto } from '../dto/response/claims-metrics-response.dto'
import { ClaimsMetricsService } from '../services/claims-metrics.service'
import { toClaimsActor } from './claims-actor'

/** Indicadores de radicación y glosas. */
@ApiTags('Claims Audit')
@ApiBearerAuth('JWT-auth')
@Controller('claims-audit/metrics')
export class ClaimsMetricsController {
  constructor(private readonly metricsService: ClaimsMetricsService) {}

  @Get()
  @HttpCode(200)
  @RequirePermission('claims:read')
  @ApiOperation({ summary: 'Indicadores: radicado, glosado (%), aceptado, recuperado, por concepto, tiempos y vencidas' })
  @ApiStandardResponse(ClaimsMetricsResponseDto, 200)
  @ApiStandardError()
  async metrics(@CurrentUser() ctx: AuthContext, @Query() query: ClaimsMetricsQueryRequestDto): Promise<ClaimsMetricsResponseDto> {
    return this.metricsService.metrics(query, toClaimsActor(ctx))
  }
}
