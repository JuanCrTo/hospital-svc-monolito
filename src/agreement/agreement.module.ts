import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { Facility } from 'src/facility/model/facility.entity'
import { Payer } from 'src/payer/model/payer.entity'
import { Agreement } from './model/agreement.entity'
import { AgreementTariff } from './model/agreement-tariff.entity'
import { AgreementService } from './services/agreement.service'
import { AgreementController } from './controllers/agreement.controller'

/** Convenios con pagadores: condiciones, tarifas pactadas y cotizador. */
@Module({
  imports: [TypeOrmModule.forFeature([Agreement, AgreementTariff, Payer, Facility]), LoggerModule],
  controllers: [AgreementController],
  providers: [AgreementService],
  exports: [AgreementService]
})
export class AgreementModule {}
