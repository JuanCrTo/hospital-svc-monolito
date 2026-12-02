import { ApiProperty } from '@nestjs/swagger'

export class EmployeeCountItemDto {
  @ApiProperty({ nullable: true, description: 'Clave agrupada (estado, departamento o tipo de vinculación)' })
  key: string | null

  @ApiProperty({ nullable: true })
  label: string | null

  @ApiProperty()
  count: number
}

export class EmployeeAbsenceItemDto {
  @ApiProperty({ format: 'uuid' })
  employeeId: string

  @ApiProperty()
  employeeCode: string

  @ApiProperty()
  fullName: string

  @ApiProperty()
  type: string

  @ApiProperty({ nullable: true })
  leaveType: string | null

  @ApiProperty({ nullable: true })
  startDate: string | null

  @ApiProperty({ nullable: true })
  endDate: string | null
}

export class EmployeeLicenseExpiryItemDto {
  @ApiProperty({ format: 'uuid' })
  employeeId: string

  @ApiProperty()
  employeeCode: string

  @ApiProperty()
  fullName: string

  @ApiProperty({ nullable: true })
  profession: string | null

  @ApiProperty({ nullable: true })
  professionalLicenseNumber: string | null

  @ApiProperty()
  professionalLicenseExpiresAt: string
}

export class EmployeeSummaryResponseDto {
  @ApiProperty()
  total: number

  @ApiProperty({ type: [EmployeeCountItemDto] })
  byStatus: EmployeeCountItemDto[]

  @ApiProperty({ type: [EmployeeCountItemDto] })
  byDepartment: EmployeeCountItemDto[]

  @ApiProperty({ type: [EmployeeCountItemDto] })
  byContractType: EmployeeCountItemDto[]

  @ApiProperty({ type: [EmployeeAbsenceItemDto], description: 'Licencias y vacaciones vigentes hoy' })
  currentAbsences: EmployeeAbsenceItemDto[]

  @ApiProperty({ type: [EmployeeLicenseExpiryItemDto], description: 'Registros profesionales que vencen en los próximos 60 días' })
  expiringLicenses: EmployeeLicenseExpiryItemDto[]
}
