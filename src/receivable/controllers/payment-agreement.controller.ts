import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import {
  CancelPaymentAgreementRequestDto,
  CreatePaymentAgreementRequestDto,
  PayInstallmentRequestDto,
  PaymentAgreementQueryRequestDto
} from '../dto/request/payment-agreement-request.dto'
import { PaymentAgreementResponseDto } from '../dto/response/payment-agreement-response.dto'
import { PaymentAgreementService } from '../services/payment-agreement.service'
import { toReceivableActor } from '../utils/actor.util'

/** Acuerdos de pago de cartera. */
@ApiTags('Receivables - Payment agreements')
@ApiBearerAuth('JWT-auth')
@Controller('receivables/payment-agreements')
export class PaymentAgreementController {
  constructor(private readonly agreementService: PaymentAgreementService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('receivable:write')
  @ApiOperation({ summary: 'Crear acuerdo de pago con cuotas iguales sobre facturas abiertas del deudor' })
  @ApiBody({ type: CreatePaymentAgreementRequestDto })
  @ApiStandardResponse(PaymentAgreementResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreatePaymentAgreementRequestDto): Promise<PaymentAgreementResponseDto> {
    return this.agreementService.create(dto, toReceivableActor(ctx))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('receivable:read')
  @ApiOperation({ summary: 'Listar acuerdos de pago' })
  @ApiStandardResponse(PaymentAgreementResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: PaymentAgreementQueryRequestDto): Promise<PaymentAgreementResponseDto[]> {
    return this.agreementService.list(query, toReceivableActor(ctx))
  }

  @Post('evaluate-defaults')
  @HttpCode(200)
  @RequirePermission('receivable:write')
  @ApiOperation({ summary: 'Detectar incumplimientos de acuerdos vigentes (cuotas vencidas fuera del plazo de gracia)' })
  @ApiStandardResponse(PaymentAgreementResponseDto, 200)
  @ApiStandardError()
  async evaluateDefaults(@CurrentUser() ctx: AuthContext): Promise<PaymentAgreementResponseDto[]> {
    return this.agreementService.evaluateDefaults(toReceivableActor(ctx))
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('receivable:read')
  @ApiOperation({ summary: 'Detalle de acuerdo de pago con cuotas' })
  @ApiStandardResponse(PaymentAgreementResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<PaymentAgreementResponseDto> {
    return this.agreementService.findById(id, toReceivableActor(ctx))
  }

  @Post(':id/installments/:installmentId/pay')
  @HttpCode(200)
  @RequirePermission('receivable:write')
  @ApiOperation({ summary: 'Marcar cuota como pagada con un pago aprobado existente' })
  @ApiBody({ type: PayInstallmentRequestDto })
  @ApiStandardResponse(PaymentAgreementResponseDto, 200)
  @ApiStandardError()
  async payInstallment(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('installmentId', ParseUUIDPipe) installmentId: string,
    @Body() dto: PayInstallmentRequestDto
  ): Promise<PaymentAgreementResponseDto> {
    return this.agreementService.payInstallment(id, installmentId, dto, toReceivableActor(ctx))
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission('receivable:write')
  @ApiOperation({ summary: 'Anular acuerdo de pago' })
  @ApiBody({ type: CancelPaymentAgreementRequestDto })
  @ApiStandardResponse(PaymentAgreementResponseDto, 200)
  @ApiStandardError()
  async cancel(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelPaymentAgreementRequestDto
  ): Promise<PaymentAgreementResponseDto> {
    return this.agreementService.cancel(id, dto, toReceivableActor(ctx))
  }
}
