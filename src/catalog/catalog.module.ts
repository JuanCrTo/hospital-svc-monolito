import { Module } from '@nestjs/common'
import { LoggerModule } from 'src/common/logging/logger.module'
import { IamModule } from 'src/iam/iam.module'
import { CatalogController } from './controllers/catalog.controller'
import { CatalogImportService } from './services/catalog-import.service'
import { CatalogItemService } from './services/catalog-item.service'
import { CatalogTypeService } from './services/catalog-type.service'

/** Catálogos administrativos (motivos, tipos, parentescos, canales…): tipos de sistema inmutables, ítems globales + del hospital, historial, CSV. */
@Module({
  imports: [LoggerModule, IamModule],
  controllers: [CatalogController],
  providers: [CatalogTypeService, CatalogItemService, CatalogImportService],
  exports: [CatalogItemService]
})
export class CatalogModule {}
