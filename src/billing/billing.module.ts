import { AgreementModule } from '../agreement/agreement.module'
import { CopayRule } from './model/copay-rule.entity'
import { InsuredBillingService } from './services/insured-billing.service'
import { InsuredBillingController } from './controllers/insured-billing.controller'
import { CreditNote } from './model/credit-note.entity'
import { CreditNoteService } from './services/credit-note.service'
import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { SequenceModule } from 'src/common/sequence/sequence.module'
import { Appointment } from 'src/appointment/model/appointment.entity'
import { InsuranceCoverage } from 'src/patient/model/insurance-coverage.entity'
import { NotificationModule } from 'src/notification/notification.module'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { Invoice } from './model/invoice.entity'
import { InvoiceLine } from './model/invoice-line.entity'
import { Payment } from './model/payment.entity'
import { InvoiceService } from './services/invoice.service'
import { PaymentService } from './services/payment.service'
import { PaymentGatewayService } from './gateway/payment-gateway.service'
import { SimulatedPaymentGatewayService } from './gateway/simulated-payment-gateway.service'
import { InvoiceController } from './controllers/invoice.controller'
import { BillingPortalController } from './controllers/billing-portal.controller'

/** Facturación al paciente y recaudo (ventanilla y pago en línea). */
@Module({
  imports: [
    TypeOrmModule.forFeature([CopayRule, CreditNote, Invoice, InvoiceLine, Payment, Appointment, InsuranceCoverage]),
    LoggerModule,
    SequenceModule,
    NotificationModule,
    PortalCoreModule,
    AgreementModule
  ],
  controllers: [InsuredBillingController, InvoiceController, BillingPortalController],
  providers: [
    InsuredBillingService,
    CreditNoteService,
    InvoiceService,
    PaymentService,
    { provide: PaymentGatewayService, useClass: SimulatedPaymentGatewayService }
  ],
  exports: [InvoiceService, PaymentService]
})
export class BillingModule {}
