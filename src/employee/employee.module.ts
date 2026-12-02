import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LoggerModule } from 'src/common/logging/logger.module'
import { Facility } from 'src/facility/model/facility.entity'
import { IamModule } from 'src/iam/iam.module'
import { Department } from 'src/iam/model/department.entity'
import { Membership } from 'src/iam/model/membership.entity'
import { EmployeeController } from './controllers/employee.controller'
import { EmployeeNovelty } from './model/employee-novelty.entity'
import { Employee } from './model/employee.entity'
import { EmployeeService } from './services/employee.service'

/** Empleados: ficha de talento humano y novedades laborales (parte empresarial interna). */
@Module({
  imports: [TypeOrmModule.forFeature([Employee, EmployeeNovelty, Department, Facility, Membership]), LoggerModule, IamModule],
  controllers: [EmployeeController],
  providers: [EmployeeService],
  exports: [EmployeeService]
})
export class EmployeeModule {}
