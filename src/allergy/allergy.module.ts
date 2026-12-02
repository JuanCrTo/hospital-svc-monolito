import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { Medication } from 'src/pharmacy/model/medication.entity'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { PatientAllergy } from './model/patient-allergy.entity'
import { AllergyService } from './services/allergy.service'
import { AllergyController } from './controllers/allergy.controller'
import { AllergyPortalController } from './controllers/allergy-portal.controller'

/** Alergias e intolerancias del paciente. Exporta AllergyService para el chequeo en farmacia. */
@Module({
  imports: [TypeOrmModule.forFeature([PatientAllergy, Medication, Encounter]), LoggerModule, PortalCoreModule],
  controllers: [AllergyController, AllergyPortalController],
  providers: [AllergyService],
  exports: [AllergyService]
})
export class AllergyModule {}
