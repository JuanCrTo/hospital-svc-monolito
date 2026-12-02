import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { Invoice } from 'src/billing/model/invoice.entity'
import { InvoiceLine } from 'src/billing/model/invoice-line.entity'
import { Payer } from 'src/payer/model/payer.entity'
import { ClaimFiling } from './model/claim-filing.entity'
import { ClaimFilingInvoice } from './model/claim-filing-invoice.entity'
import { ClaimGlosa } from './model/claim-glosa.entity'
import { ClaimGlosaEvent } from './model/claim-glosa-event.entity'
import { ClaimFilingService } from './services/claim-filing.service'
import { ClaimGlosaService } from './services/claim-glosa.service'
import { ClaimsMetricsService } from './services/claims-metrics.service'
import { ClaimFilingController } from './controllers/claim-filing.controller'
import { ClaimGlosaController } from './controllers/claim-glosa.controller'
import { ClaimsMetricsController } from './controllers/claims-metrics.controller'

/** Auditoría de cuentas médicas: radicación ante pagadores y gestión de glosas (Res. 3047/2008). */
@Module({
  imports: [TypeOrmModule.forFeature([ClaimFiling, ClaimFilingInvoice, ClaimGlosa, ClaimGlosaEvent, Invoice, InvoiceLine, Payer]), LoggerModule],
  controllers: [ClaimFilingController, ClaimGlosaController, ClaimsMetricsController],
  providers: [ClaimFilingService, ClaimGlosaService, ClaimsMetricsService],
  exports: [ClaimFilingService, ClaimGlosaService]
})
export class ClaimsAuditModule {}
