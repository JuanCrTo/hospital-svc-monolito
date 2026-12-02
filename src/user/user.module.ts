import { forwardRef, Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { UserService } from './user.service'
import { UserController } from './user.controller'
import { UserEntity } from './model/user.entity'
import { PasswordResetToken } from './model/password-reset-token.entity'
import { PasswordResetService } from './password-reset/password-reset.service'
import { Membership } from 'src/iam/model/membership.entity'
import { RefreshToken } from 'src/iam/model/refresh-token.entity'
import { PatientModule } from 'src/patient/patient.module'
import { EmailModule } from 'src/email/email.module'
import { LoggerModule } from 'src/common/logging/logger.module'

@Module({
  imports: [
    TypeOrmModule.forFeature([UserEntity, Membership, RefreshToken, PasswordResetToken]),
    PatientModule,
    LoggerModule,
    forwardRef(() => EmailModule)
  ],
  controllers: [UserController],
  providers: [UserService, PasswordResetService],
  exports: [UserService, PasswordResetService, TypeOrmModule]
})
export class UserModule {}
