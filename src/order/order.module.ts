import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { OrderController } from './order.controller'
import { OrderService } from './order.service'
import { ClinicalOrder } from './model/clinical-order.entity'
import { LabResult } from './model/lab-result.entity'
import { ImagingStudy } from './model/imaging-study.entity'
import { Attachment } from './model/attachment.entity'
import { StorageModule } from 'src/common/storage/storage.module'

@Module({
  imports: [TypeOrmModule.forFeature([ClinicalOrder, LabResult, ImagingStudy, Attachment, Encounter]), LoggerModule, StorageModule],
  controllers: [OrderController],
  providers: [OrderService],
  exports: [OrderService, TypeOrmModule]
})
export class OrderModule {}
