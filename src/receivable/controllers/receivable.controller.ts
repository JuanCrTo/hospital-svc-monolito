import { Controller, Get, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Query, Res } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiParam, ApiProduces, ApiTags } from '@nestjs/swagger'
import { Response } from 'express'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { DEBTOR_TYPES, DebtorType } from '../constants/receivable.constants'
import { AgingQueryRequestDto, ReceivableQueryRequestDto } from '../dto/request/receivable-query-request.dto'
import { AgingResponseDto } from '../dto/response/aging-response.dto'
import { DebtorResponseDto } from '../dto/response/debtor-response.dto'
import { ProvisionResponseDto, ReceivableSummaryResponseDto } from '../dto/response/receivable-summary-response.dto'
import { ReceivableAgingService } from '../services/receivable-aging.service'
import { toReceivableActor } from '../utils/actor.util'

/** Estado de cartera (cuentas por cobrar). */
@ApiTags('Receivables')
@ApiBearerAuth('JWT-auth')
@Controller('receivables')
export class ReceivableController {
  constructor(private readonly agingService: ReceivableAgingService) {}

  @Get('aging')
  @HttpCode(200)
  @RequirePermission('receivable:read')
  @ApiOperation({ summary: 'Cartera por edades agrupada por pagador (y particulares)' })
  @ApiStandardResponse(AgingResponseDto, 200)
  @ApiStandardError()
  async aging(@CurrentUser() ctx: AuthContext, @Query() query: AgingQueryRequestDto): Promise<AgingResponseDto> {
    return this.agingService.aging(toReceivableActor(ctx).tenantId, query)
  }

  @Get('aging/export')
  @RequirePermission('receivable:read')
  @ApiProduces('text/csv')
  @ApiOperation({ summary: 'Exportar cartera por edades en CSV' })
  @ApiStandardError()
  async exportAging(@CurrentUser() ctx: AuthContext, @Query() query: AgingQueryRequestDto, @Res() res: Response): Promise<void> {
    const file = await this.agingService.agingCsv(toReceivableActor(ctx).tenantId, query)
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).send(file.content)
  }

  @Get('summary')
  @HttpCode(200)
  @RequirePermission('receivable:read')
  @ApiOperation({ summary: 'Resumen: cartera total, vencida, recaudo del mes y DSO aproximado' })
  @ApiStandardResponse(ReceivableSummaryResponseDto, 200)
  @ApiStandardError()
  async summary(@CurrentUser() ctx: AuthContext, @Query() query: ReceivableQueryRequestDto): Promise<ReceivableSummaryResponseDto> {
    return this.agingService.summary(toReceivableActor(ctx).tenantId, query)
  }

  @Get('provision')
  @HttpCode(200)
  @RequirePermission('receivable:read')
  @ApiOperation({ summary: 'Provisión / deterioro sugerido por edad de cartera' })
  @ApiStandardResponse(ProvisionResponseDto, 200)
  @ApiStandardError()
  async provision(@CurrentUser() ctx: AuthContext, @Query() query: ReceivableQueryRequestDto): Promise<ProvisionResponseDto> {
    return this.agingService.provision(toReceivableActor(ctx).tenantId, query)
  }

  @Get('debtors/:debtorType/:debtorId')
  @HttpCode(200)
  @RequirePermission('receivable:read')
  @ApiOperation({ summary: 'Detalle de cartera de un deudor (pagador o paciente particular)' })
  @ApiParam({ name: 'debtorType', enum: DEBTOR_TYPES })
  @ApiStandardResponse(DebtorResponseDto, 200)
  @ApiStandardError()
  async debtor(
    @CurrentUser() ctx: AuthContext,
    @Param('debtorType', new ParseEnumPipe(Object.fromEntries(DEBTOR_TYPES.map(t => [t, t])))) debtorType: DebtorType,
    @Param('debtorId', ParseUUIDPipe) debtorId: string,
    @Query() query: ReceivableQueryRequestDto
  ): Promise<DebtorResponseDto> {
    return this.agingService.debtor(toReceivableActor(ctx).tenantId, debtorType, debtorId, query)
  }
}
