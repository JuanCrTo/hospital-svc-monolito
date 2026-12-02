import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { RoomController } from './controllers/room.controller'
import { RoomStatusHistory } from './model/room-status-history.entity'
import { Room } from './model/room.entity'
import { RoomAvailabilityService } from './services/room-availability.service'
import { RoomService } from './services/room.service'

/** Consultorios: catálogo por sede, estado con historial, disponibilidad y ocupación. */
@Module({
  imports: [TypeOrmModule.forFeature([Room, RoomStatusHistory]), LoggerModule],
  controllers: [RoomController],
  providers: [RoomService, RoomAvailabilityService],
  exports: [RoomService]
})
export class RoomModule {}
