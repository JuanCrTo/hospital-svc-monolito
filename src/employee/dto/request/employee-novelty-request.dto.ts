import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsDateString, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, MaxLength, Min } from 'class-validator'
import { EMPLOYEE_LEAVE_TYPES, EMPLOYEE_NOVELTY_TYPES, EmployeeLeaveType, EmployeeNoveltyType } from '../../constants/employee.constants'

export class CreateEmployeeNoveltyRequestDto {
  @ApiProperty({ enum: EMPLOYEE_NOVELTY_TYPES })
  @IsIn(EMPLOYEE_NOVELTY_TYPES)
  type: EmployeeNoveltyType

  @ApiPropertyOptional({ enum: EMPLOYEE_LEAVE_TYPES, description: 'Obligatorio para licencia' })
  @IsOptional()
  @IsIn(EMPLOYEE_LEAVE_TYPES)
  leaveType?: EmployeeLeaveType

  @ApiPropertyOptional({ example: '2026-11-20', description: 'Inicio (licencia, vacaciones, suspensión) o fecha efectiva' })
  @IsOptional()
  @IsDateString()
  startDate?: string

  @ApiPropertyOptional({ example: '2026-12-05' })
  @IsOptional()
  @IsDateString()
  endDate?: string

  @ApiPropertyOptional({ description: 'Nuevo cargo (cambio_cargo)' })
  @IsOptional()
  @IsString()
  @Length(2, 160)
  positionTitle?: string

  @ApiPropertyOptional({ description: 'Nuevo código de cargo (cambio_cargo)' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  positionCode?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Nuevo departamento (cambio_departamento)' })
  @IsOptional()
  @IsUUID()
  departmentId?: string

  @ApiPropertyOptional({ format: 'uuid', description: 'Nueva sede principal (cambio_sede)' })
  @IsOptional()
  @IsUUID()
  primaryFacilityId?: string

  @ApiPropertyOptional({ description: 'Nuevo salario base (cambio_salario)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  baseSalary?: number

  @ApiPropertyOptional({ description: 'Motivo (obligatorio en retiro y suspensión)' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string
}
