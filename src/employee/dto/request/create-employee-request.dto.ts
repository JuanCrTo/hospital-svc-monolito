import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger'
import { IsDateString, IsEmail, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, MaxLength, Min } from 'class-validator'
import {
  EMPLOYEE_CONTRACT_TYPES,
  EMPLOYEE_DOCUMENT_TYPES,
  EMPLOYEE_SEXES,
  EMPLOYEE_WORK_SCHEDULES,
  EmployeeContractType,
  EmployeeDocumentType,
  EmployeeSex,
  EmployeeWorkSchedule
} from '../../constants/employee.constants'

export class CreateEmployeeRequestDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Usuario del tenant a vincular (opcional)' })
  @IsOptional()
  @IsUUID()
  userId?: string

  @ApiProperty({ enum: EMPLOYEE_DOCUMENT_TYPES })
  @IsIn(EMPLOYEE_DOCUMENT_TYPES)
  documentType: EmployeeDocumentType

  @ApiProperty({ example: '1020304050' })
  @IsString()
  @Length(3, 30)
  documentNumber: string

  @ApiProperty({ example: 'Ana María' })
  @IsString()
  @Length(1, 120)
  firstName: string

  @ApiProperty({ example: 'Gómez Pérez' })
  @IsString()
  @Length(1, 120)
  lastName: string

  @ApiPropertyOptional({ example: '1990-05-20' })
  @IsOptional()
  @IsDateString()
  birthDate?: string

  @ApiPropertyOptional({ enum: EMPLOYEE_SEXES })
  @IsOptional()
  @IsIn(EMPLOYEE_SEXES)
  sex?: EmployeeSex

  @ApiPropertyOptional({ example: '+573001234567' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string

  @ApiPropertyOptional({ example: 'ana@example.com' })
  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  personalEmail?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  emergencyContactName?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  emergencyContactPhone?: string

  @ApiPropertyOptional({ example: 'Cónyuge' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  emergencyContactRelationship?: string

  @ApiProperty({ example: 'Enfermera jefe' })
  @IsString()
  @Length(2, 160)
  positionTitle: string

  @ApiPropertyOptional({ example: 'head_nurse', description: 'Código del catálogo de plantillas de roles' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  positionCode?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  departmentId?: string

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  primaryFacilityId?: string

  @ApiProperty({ enum: EMPLOYEE_CONTRACT_TYPES })
  @IsIn(EMPLOYEE_CONTRACT_TYPES)
  contractType: EmployeeContractType

  @ApiProperty({ example: '2026-01-15' })
  @IsDateString()
  hireDate: string

  @ApiProperty({ enum: EMPLOYEE_WORK_SCHEDULES })
  @IsIn(EMPLOYEE_WORK_SCHEDULES)
  workSchedule: EmployeeWorkSchedule

  @ApiPropertyOptional({ example: 3500000 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  baseSalary?: number

  @ApiPropertyOptional({ example: 'Enfermería' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  profession?: string

  @ApiPropertyOptional({ example: 'RETHUS-123456' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  professionalLicenseNumber?: string

  @ApiPropertyOptional({ example: '2030-12-31' })
  @IsOptional()
  @IsDateString()
  professionalLicenseExpiresAt?: string
}

/** Cargo, departamento, sede y salario cambian solo mediante novedades. */
export class UpdateEmployeeRequestDto extends PartialType(
  OmitType(CreateEmployeeRequestDto, ['userId', 'positionTitle', 'positionCode', 'departmentId', 'primaryFacilityId', 'baseSalary'] as const)
) {}
