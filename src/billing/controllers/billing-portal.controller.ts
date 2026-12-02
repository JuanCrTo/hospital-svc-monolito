import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBody, ApiHeader, ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { InvoiceService } from '../services/invoice.service'
import { PaymentService } from '../services/payment.service'
import { InvoiceQueryRequestDto } from '../dto/request/invoice-query-request.dto'
import { PortalPaymentRequestDto } from '../dto/request/portal-payment-request.dto'
import { BillingSummaryResponseDto, InvoiceResponseDto } from '../dto/response/invoice-response.dto'
import { PaymentResponseDto } from '../dto/response/payment-response.dto'

@PatientPortalEndpoint()
@Controller('portal/billing')
export class BillingPortalController {
  constructor(
    private readonly invoiceService: InvoiceService,
    private readonly paymentService: PaymentService
  ) {}

  @Get('summary')
  @HttpCode(200)
  @ApiOperation({ summary: 'Estado de cuenta: facturado, pagado, saldo y mora' })
  @ApiStandardResponse(BillingSummaryResponseDto, 200)
  @ApiStandardError()
  async summary(@CurrentPatient() patient: PatientContext): Promise<BillingSummaryResponseDto> {
    return this.invoiceService.summaryForPatient(patient.tenantId, patient.patientId)
  }

  @Get('invoices')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis facturas' })
  @ApiStandardResponse(InvoiceResponseDto, 200)
  @ApiStandardError()
  async invoices(@CurrentPatient() patient: PatientContext, @Query() query: InvoiceQueryRequestDto): Promise<InvoiceResponseDto[]> {
    return this.invoiceService.list(patient.tenantId, { ...query, patientId: patient.patientId, excludeDrafts: true, billTo: 'patient' })
  }

  @Get('invoices/:id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Detalle de mi factura' })
  @ApiStandardResponse(InvoiceResponseDto, 200)
  @ApiStandardError()
  async invoice(@CurrentPatient() patient: PatientContext, @Param('id', ParseUUIDPipe) id: string): Promise<InvoiceResponseDto> {
    return this.invoiceService.findById(id, patient.tenantId, patient.patientId)
  }

  @Post('invoices/:id/payments')
  @HttpCode(201)
  @ApiOperation({
    summary: 'Pagar factura en línea (total o abono)',
    description:
      'Devuelve el pago en estado approved/rejected, o pending si la pasarela no respondió (se concilia automáticamente). ' +
      'Reintentar con la misma Idempotency-Key devuelve el mismo pago y nunca cobra dos veces.'
  })
  @ApiHeader({ name: 'Idempotency-Key', required: false, description: 'Clave única por intento de pago (recomendada: UUID generado en el frontend)' })
  @ApiBody({ type: PortalPaymentRequestDto })
  @ApiStandardResponse(PaymentResponseDto, 201)
  @ApiStandardError()
  async pay(
    @CurrentPatient() patient: PatientContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PortalPaymentRequestDto,
    @Headers('idempotency-key') idempotencyKey?: string
  ): Promise<PaymentResponseDto> {
    return this.paymentService.payFromPortal(id, dto, patient, idempotencyKey)
  }

  @Get('payments')
  @HttpCode(200)
  @ApiOperation({ summary: 'Historial de mis pagos' })
  @ApiStandardResponse(PaymentResponseDto, 200)
  @ApiStandardError()
  async payments(@CurrentPatient() patient: PatientContext): Promise<PaymentResponseDto[]> {
    return this.paymentService.listForPatient(patient.tenantId, patient.patientId)
  }
}
