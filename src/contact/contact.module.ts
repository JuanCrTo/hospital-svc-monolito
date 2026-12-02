import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { Facility } from 'src/facility/model/facility.entity'
import { PortalCoreModule } from 'src/portal/core/portal-core.module'
import { ContactChannel } from './model/contact-channel.entity'
import { PatientEmergencyContact } from './model/patient-emergency-contact.entity'
import { ContactChannelService } from './services/contact-channel.service'
import { EmergencyContactService } from './services/emergency-contact.service'
import { ContactChannelController } from './controllers/contact-channel.controller'
import { ContactPublicController } from './controllers/contact-public.controller'
import { ContactPortalController } from './controllers/contact-portal.controller'

/** Canales de contacto del hospital, información de urgencias y contactos de emergencia del paciente. */
@Module({
  imports: [TypeOrmModule.forFeature([ContactChannel, PatientEmergencyContact, Facility]), LoggerModule, PortalCoreModule],
  controllers: [ContactChannelController, ContactPublicController, ContactPortalController],
  providers: [ContactChannelService, EmergencyContactService],
  exports: [ContactChannelService, EmergencyContactService]
})
export class ContactModule {}
