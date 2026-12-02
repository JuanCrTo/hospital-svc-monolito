import { Module } from '@nestjs/common'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { PortalSectionsController } from './portal-sections.controller'
import { PortalSectionsService } from './portal-sections.service'

/** Menú del portal filtrado: qué secciones condicionales tienen contenido para el paciente. */
@Module({
  imports: [PortalCoreModule],
  controllers: [PortalSectionsController],
  providers: [PortalSectionsService]
})
export class PortalSectionsModule {}
