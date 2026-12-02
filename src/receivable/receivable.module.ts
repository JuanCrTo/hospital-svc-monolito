import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { Invoice } from 'src/billing/model/invoice.entity'
import { Payment } from 'src/billing/model/payment.entity'
import { Payer } from 'src/payer/model/payer.entity'
import { CollectionAction } from './model/collection-action.entity'
import { PaymentAgreement } from './model/payment-agreement.entity'
import { PaymentAgreementInvoice } from './model/payment-agreement-invoice.entity'
import { PaymentAgreementInstallment } from './model/payment-agreement-installment.entity'
import { ReceivableAgingService } from './services/receivable-aging.service'
import { CollectionActionService } from './services/collection-action.service'
import { PaymentAgreementService } from './services/payment-agreement.service'
import { ReceivableController } from './controllers/receivable.controller'
import { CollectionActionController } from './controllers/collection-action.controller'
import { PaymentAgreementController } from './controllers/payment-agreement.controller'

/** Cartera: estado por edades, gestión de cobro, acuerdos de pago y provisión. */
@Module({
  imports: [
    TypeOrmModule.forFeature([CollectionAction, PaymentAgreement, PaymentAgreementInvoice, PaymentAgreementInstallment, Invoice, Payment, Payer]),
    LoggerModule
  ],
  controllers: [ReceivableController, CollectionActionController, PaymentAgreementController],
  providers: [ReceivableAgingService, CollectionActionService, PaymentAgreementService],
  exports: [ReceivableAgingService]
})
export class ReceivableModule {}
