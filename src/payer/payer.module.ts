import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { InsuranceCoverage } from 'src/patient/model/insurance-coverage.entity'
import { PayerController } from './controllers/payer.controller'
import { Payer } from './model/payer.entity'
import { PayerService } from './services/payer.service'

/** EPS/aseguradoras: maestro de pagadores por tenant (parte empresarial interna). */
@Module({
  imports: [TypeOrmModule.forFeature([Payer, InsuranceCoverage]), LoggerModule],
  controllers: [PayerController],
  providers: [PayerService],
  exports: [PayerService]
})
export class PayerModule {}
