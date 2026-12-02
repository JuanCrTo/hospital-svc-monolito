import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { EquipmentController } from './controllers/equipment.controller'
import { EquipmentCertification } from './model/equipment-certification.entity'
import { EquipmentHistory } from './model/equipment-history.entity'
import { MedicalEquipment } from './model/medical-equipment.entity'
import { EquipmentCertificationService } from './services/equipment-certification.service'
import { EquipmentService } from './services/equipment.service'

/** Equipos médicos: hoja de vida, estados con historial, traslados, calibraciones, alertas y depreciación. */
@Module({
  imports: [TypeOrmModule.forFeature([MedicalEquipment, EquipmentHistory, EquipmentCertification]), LoggerModule],
  controllers: [EquipmentController],
  providers: [EquipmentService, EquipmentCertificationService],
  exports: [EquipmentService]
})
export class EquipmentModule {}
