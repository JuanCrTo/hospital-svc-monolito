import { Module } from '@nestjs/common'
import { LoggerModule } from 'src/common/logging/logger.module'
import { IndicatorController } from './controllers/indicator.controller'
import { IndicatorDefinitionService } from './services/indicator-definition.service'
import { IndicatorScopeService } from './services/indicator-scope.service'
import { IndicatorSnapshotService } from './services/indicator-snapshot.service'
import { IndicatorSourceService } from './services/indicator-source.service'
import { IndicatorTargetService } from './services/indicator-target.service'

/** Indicadores de gestión: definiciones sobre fuentes cerradas, metas con semáforo, valores por periodo, alertas y tendencias. */
@Module({
  imports: [LoggerModule],
  controllers: [IndicatorController],
  providers: [IndicatorScopeService, IndicatorSourceService, IndicatorDefinitionService, IndicatorTargetService, IndicatorSnapshotService]
})
export class IndicatorsModule {}
