import { Module } from '@nestjs/common'
import { LoggerModule } from 'src/common/logging/logger.module'
import { IamModule } from 'src/iam/iam.module'
import { SupplierController } from './controllers/supplier.controller'
import { SupplierDocumentService } from './services/supplier-document.service'
import { SupplierEvaluationService } from './services/supplier-evaluation.service'
import { SupplierService } from './services/supplier.service'

/** Proveedores: catálogo, estado con historial, documentos con vencimiento, evaluaciones y datos bancarios protegidos. */
@Module({
  imports: [LoggerModule, IamModule],
  controllers: [SupplierController],
  providers: [SupplierService, SupplierDocumentService, SupplierEvaluationService],
  exports: [SupplierService]
})
export class SupplierModule {}
