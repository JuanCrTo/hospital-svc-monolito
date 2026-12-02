import { Module } from '@nestjs/common'
import { LoggerModule } from 'src/common/logging/logger.module'
import { IamModule } from 'src/iam/iam.module'
import { ParameterController } from './controllers/parameter.controller'
import { HospitalProfileService } from './services/hospital-profile.service'
import { ParameterRequestService } from './services/parameter-request.service'
import { ParameterService } from './services/parameter.service'

/** Parámetros configurables del hospital (por hospital/sede, con historial y aprobación de sensibles) y su perfil institucional. */
@Module({
  imports: [LoggerModule, IamModule],
  controllers: [ParameterController],
  providers: [ParameterService, ParameterRequestService, HospitalProfileService],
  exports: [ParameterService]
})
export class HospitalParametersModule {}
