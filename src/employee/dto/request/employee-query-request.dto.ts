import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'
import { EMPLOYEE_CONTRACT_TYPES, EMPLOYEE_STATUSES, EmployeeContractType, EmployeeStatus } from '../../constants/employee.constants'

export class EmployeeQueryRequestDto {
  @ApiPropertyOptional({ enum: EMPLOYEE_STATUSES })
  @IsOptional()
  @IsIn(EMPLOYEE_STATUSES)
  status?: EmployeeStatus

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  departmentId?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Sede principal' })
  @IsOptional()
  @IsUUID()
  facilityId?: string

  @ApiPropertyOptional({ enum: EMPLOYEE_CONTRACT_TYPES })
  @IsOptional()
  @IsIn(EMPLOYEE_CONTRACT_TYPES)
  contractType?: EmployeeContractType

  @ApiPropertyOptional({ description: 'Nombre, documento o código de empleado' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string
}
