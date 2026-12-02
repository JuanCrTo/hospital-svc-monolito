import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { ServiceConfigController } from './controllers/service-config.controller'
import { HospitalServiceHistory } from './model/hospital-service-history.entity'
import { HospitalServiceSchedule } from './model/hospital-service-schedule.entity'
import { HospitalService } from './model/hospital-service.entity'
import { ModuleFlagHistory } from './model/module-flag-history.entity'
import { ModuleFlag } from './model/module-flag.entity'
import { HospitalServiceService } from './services/hospital-service.service'
import { ModuleFlagService } from './services/module-flag.service'

/** Configuración de servicios habilitados por sede (con horarios) y banderas de módulos por hospital y sede. */
@Module({
  imports: [
    TypeOrmModule.forFeature([HospitalService, HospitalServiceSchedule, HospitalServiceHistory, ModuleFlag, ModuleFlagHistory]),
    LoggerModule
  ],
  controllers: [ServiceConfigController],
  providers: [HospitalServiceService, ModuleFlagService],
  exports: [ModuleFlagService]
})
export class ServiceConfigModule {}
