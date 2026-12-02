import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { InvoiceService } from '../services/invoice.service'
import { PaymentService } from '../services/payment.service'
import { CreditNoteService } from '../services/credit-note.service'
import { CreateCreditNoteRequestDto } from '../dto/request/create-credit-note-request.dto'
import { CreateInvoiceRequestDto } from '../dto/request/create-invoice-request.dto'
import { UpdateInvoiceRequestDto } from '../dto/request/update-invoice-request.dto'
import { VoidInvoiceRequestDto } from '../dto/request/void-invoice-request.dto'
import { RegisterPaymentRequestDto } from '../dto/request/register-payment-request.dto'
import { StaffInvoiceQueryRequestDto } from '../dto/request/invoice-query-request.dto'
import { InvoiceResponseDto } from '../dto/response/invoice-response.dto'
import { PaymentResponseDto } from '../dto/response/payment-response.dto'

@ApiTags('Facturación')
@ApiBearerAuth('JWT-auth')
@Controller('billing/invoices')
export class InvoiceController {
  constructor(
    private readonly invoiceService: InvoiceService,
    private readonly creditNoteService: CreditNoteService,
    private readonly paymentService: PaymentService
  ) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('billing:write')
  @ApiOperation({ summary: 'Crear factura en borrador' })
  @ApiBody({ type: CreateInvoiceRequestDto })
  @ApiStandardResponse(InvoiceResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateInvoiceRequestDto): Promise<InvoiceResponseDto> {
    return this.invoiceService.createDraft(dto, ctx.tenantId, ctx.facilityId, ctx.userId)
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('billing:read')
  @ApiOperation({ summary: 'Listar facturas' })
  @ApiStandardResponse(InvoiceResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: StaffInvoiceQueryRequestDto): Promise<InvoiceResponseDto[]> {
    return this.invoiceService.list(ctx.tenantId, query)
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('billing:read')
  @ApiOperation({ summary: 'Detalle de factura (líneas y pagos)' })
  @ApiStandardResponse(InvoiceResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<InvoiceResponseDto> {
    return this.invoiceService.findById(id, ctx.tenantId)
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission('billing:write')
  @ApiOperation({ summary: 'Modificar borrador (reemplaza líneas si se envían)' })
  @ApiBody({ type: UpdateInvoiceRequestDto })
  @ApiStandardResponse(InvoiceResponseDto, 200)
  @ApiStandardError()
  async update(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInvoiceRequestDto
  ): Promise<InvoiceResponseDto> {
    return this.invoiceService.updateDraft(id, dto, ctx.tenantId)
  }

  @Post(':id/issue')
  @HttpCode(200)
  @RequirePermission('billing:write')
  @ApiOperation({ summary: 'Emitir factura (asigna consecutivo y notifica al paciente)' })
  @ApiStandardResponse(InvoiceResponseDto, 200)
  @ApiStandardError()
  async issue(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<InvoiceResponseDto> {
    return this.invoiceService.issue(id, ctx.tenantId)
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequirePermission('billing:write')
  @ApiOperation({ summary: 'Anular factura sin pagos' })
  @ApiBody({ type: VoidInvoiceRequestDto })
  @ApiStandardResponse(InvoiceResponseDto, 200)
  @ApiStandardError()
  async void(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidInvoiceRequestDto
  ): Promise<InvoiceResponseDto> {
    return this.invoiceService.void(id, dto, ctx.tenantId, ctx.userId)
  }

  @Post(':id/credit-notes')
  @HttpCode(201)
  @RequirePermission('billing:write')
  @ApiOperation({ summary: 'Emitir nota crédito sobre una factura emitida (total o parcial del saldo pendiente)' })
  @ApiBody({ type: CreateCreditNoteRequestDto })
  @ApiStandardError()
  async createCreditNote(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateCreditNoteRequestDto) {
    return this.creditNoteService.create(id, dto, ctx.tenantId, ctx.userId)
  }

  @Get(':id/credit-notes')
  @HttpCode(200)
  @RequirePermission('billing:read')
  @ApiStandardError()
  async creditNotes(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.creditNoteService.listForInvoice(id, ctx.tenantId)
  }

  @Post('payments/reconcile')
  @HttpCode(200)
  @RequirePermission('payment:write')
  @ApiOperation({ summary: 'Conciliar ahora los pagos en línea pendientes de este hospital con la pasarela' })
  @ApiStandardError()
  async reconcilePayments(@CurrentUser() ctx: AuthContext): Promise<{ checked: number; resolved: number }> {
    return this.paymentService.reconcileTenant(ctx.tenantId)
  }

  @Post(':id/payments')
  @HttpCode(201)
  @RequirePermission('payment:write')
  @ApiOperation({ summary: 'Registrar pago en ventanilla' })
  @ApiBody({ type: RegisterPaymentRequestDto })
  @ApiStandardResponse(PaymentResponseDto, 201)
  @ApiStandardError()
  async registerPayment(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RegisterPaymentRequestDto
  ): Promise<PaymentResponseDto> {
    return this.paymentService.registerAtFrontDesk(id, dto, ctx.tenantId, ctx.userId)
  }

  @Get(':id/payments')
  @HttpCode(200)
  @RequirePermission('billing:read')
  @ApiOperation({ summary: 'Pagos de una factura' })
  @ApiStandardResponse(PaymentResponseDto, 200)
  @ApiStandardError()
  async payments(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<PaymentResponseDto[]> {
    return this.paymentService.listForInvoice(id, ctx.tenantId)
  }
}
