import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  EMPLOYEE_CONTRACT_TYPES,
  EMPLOYEE_LEAVE_TYPES,
  EMPLOYEE_NOVELTY_TYPES,
  EMPLOYEE_STATUSES,
  EMPLOYEE_WORK_SCHEDULES
} from '../../constants/employee.constants'

export class EmployeeNoveltyResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ enum: EMPLOYEE_NOVELTY_TYPES })
  type: string

  @ApiProperty({ enum: EMPLOYEE_LEAVE_TYPES, nullable: true })
  leaveType: string | null

  @ApiProperty({ nullable: true })
  startDate: string | null

  @ApiProperty({ nullable: true })
  endDate: string | null

  @ApiProperty({ enum: EMPLOYEE_STATUSES })
  previousStatus: string

  @ApiProperty({ enum: EMPLOYEE_STATUSES })
  newStatus: string

  @ApiProperty({ nullable: true, type: Object })
  previousValue: Record<string, unknown> | null

  @ApiProperty({ nullable: true, type: Object })
  newValue: Record<string, unknown> | null

  @ApiProperty({ nullable: true })
  reason: string | null

  @ApiProperty({ format: 'uuid' })
  createdBy: string

  @ApiProperty()
  createdAt: Date
}

export class EmployeeResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ example: 'EMP-000001' })
  employeeCode: string

  @ApiProperty({ format: 'uuid', nullable: true })
  userId: string | null

  @ApiProperty()
  documentType: string

  @ApiProperty()
  documentNumber: string

  @ApiProperty()
  firstName: string

  @ApiProperty()
  lastName: string

  @ApiProperty({ nullable: true })
  birthDate: string | null

  @ApiProperty({ nullable: true })
  sex: string | null

  @ApiProperty({ nullable: true })
  phone: string | null

  @ApiProperty({ nullable: true })
  personalEmail: string | null

  @ApiProperty({ nullable: true })
  address: string | null

  @ApiProperty({ nullable: true })
  emergencyContactName: string | null

  @ApiProperty({ nullable: true })
  emergencyContactPhone: string | null

  @ApiProperty({ nullable: true })
  emergencyContactRelationship: string | null

  @ApiProperty()
  positionTitle: string

  @ApiProperty({ nullable: true })
  positionCode: string | null

  @ApiProperty({ format: 'uuid', nullable: true })
  departmentId: string | null

  @ApiProperty({ nullable: true })
  departmentName: string | null

  @ApiProperty({ format: 'uuid', nullable: true })
  primaryFacilityId: string | null

  @ApiProperty({ nullable: true })
  primaryFacilityName: string | null

  @ApiProperty({ enum: EMPLOYEE_CONTRACT_TYPES })
  contractType: string

  @ApiProperty()
  hireDate: string

  @ApiProperty({ nullable: true })
  terminationDate: string | null

  @ApiProperty({ nullable: true })
  terminationReason: string | null

  @ApiProperty({ enum: EMPLOYEE_WORK_SCHEDULES })
  workSchedule: string

  @ApiPropertyOptional({ nullable: true, description: 'Solo visible con employee:write' })
  baseSalary?: number | null

  @ApiProperty({ enum: EMPLOYEE_STATUSES })
  status: string

  @ApiProperty({ nullable: true })
  profession: string | null

  @ApiProperty({ nullable: true })
  professionalLicenseNumber: string | null

  @ApiProperty({ nullable: true })
  professionalLicenseExpiresAt: string | null

  @ApiProperty()
  createdAt: Date

  @ApiProperty()
  updatedAt: Date

  @ApiPropertyOptional({ type: [EmployeeNoveltyResponseDto] })
  novelties?: EmployeeNoveltyResponseDto[]
}
