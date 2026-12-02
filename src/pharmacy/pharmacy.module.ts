import { InventoryService } from './inventory.service'
import { StockAdjustmentRequest } from './model/stock-adjustment-request.entity'
import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { Medication } from './model/medication.entity'
import { InventoryItem } from './model/inventory-item.entity'
import { StockMovement } from './model/stock-movement.entity'
import { Prescription } from './model/prescription.entity'
import { PrescriptionLine } from './model/prescription-line.entity'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { PharmacyController } from './pharmacy.controller'
import { PharmacyService } from './pharmacy.service'
import { LoggerModule } from 'src/common/logging/logger.module'
import { AllergyModule } from 'src/allergy/allergy.module'

@Module({
  imports: [
    TypeOrmModule.forFeature([Medication, InventoryItem, StockMovement, StockAdjustmentRequest, Prescription, PrescriptionLine, Encounter]),
    LoggerModule,
    AllergyModule
  ],
  controllers: [PharmacyController],
  providers: [PharmacyService, InventoryService],
  exports: [PharmacyService, InventoryService]
})
export class PharmacyModule {}
