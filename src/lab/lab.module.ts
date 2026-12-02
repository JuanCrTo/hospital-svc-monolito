import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { NotificationModule } from 'src/notification/notification.module'
import { OrderModule } from 'src/order/order.module'
import { PatientEntity } from 'src/patient/model/patient.entity'
import { LabCatalogController } from './controllers/lab-catalog.controller'
import { LabMetricsController } from './controllers/lab-metrics.controller'
import { LabResultController } from './controllers/lab-result.controller'
import { LabSpecimenController } from './controllers/lab-specimen.controller'
import { LabAnalyte } from './model/lab-analyte.entity'
import { LabReferenceRange } from './model/lab-reference-range.entity'
import { LabSpecimenResult } from './model/lab-specimen-result.entity'
import { LabSpecimen } from './model/lab-specimen.entity'
import { LabTest } from './model/lab-test.entity'
import { LabCatalogService } from './services/lab-catalog.service'
import { LabMetricsService } from './services/lab-metrics.service'
import { LabResultService } from './services/lab-result.service'
import { LabSpecimenService } from './services/lab-specimen.service'

/** Gestión interna del laboratorio clínico (catálogo, muestras, resultados, indicadores). */
@Module({
  imports: [
    TypeOrmModule.forFeature([LabTest, LabAnalyte, LabReferenceRange, LabSpecimen, LabSpecimenResult, PatientEntity]),
    OrderModule,
    NotificationModule,
    LoggerModule
  ],
  controllers: [LabCatalogController, LabSpecimenController, LabResultController, LabMetricsController],
  providers: [LabCatalogService, LabSpecimenService, LabResultService, LabMetricsService],
  exports: [LabCatalogService, LabSpecimenService]
})
export class LabModule {}
