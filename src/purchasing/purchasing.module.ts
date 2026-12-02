import { Module } from '@nestjs/common'
import { LoggerModule } from 'src/common/logging/logger.module'
import { PharmacyModule } from 'src/pharmacy/pharmacy.module'
import { PurchasingController } from './controllers/purchasing.controller'
import { PurchaseOrderService } from './services/purchase-order.service'
import { PurchaseReceiptService } from './services/purchase-receipt.service'
import { PurchaseReportService } from './services/purchase-report.service'
import { PurchaseRequestService } from './services/purchase-request.service'
import { PurchaseSettingsService } from './services/purchase-settings.service'

/** Compras: solicitudes → órdenes (aprobación con tope) → recepciones que alimentan el inventario de farmacia. */
@Module({
  imports: [LoggerModule, PharmacyModule],
  controllers: [PurchasingController],
  providers: [PurchaseSettingsService, PurchaseRequestService, PurchaseOrderService, PurchaseReceiptService, PurchaseReportService]
})
export class PurchasingModule {}
