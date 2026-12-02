import { EmployeeNoveltyResponseDto, EmployeeResponseDto } from '../dto/response/employee-response.dto'
import { EmployeeMapOptions } from '../interfaces/employee.interface'
import { EmployeeNovelty } from '../model/employee-novelty.entity'
import { Employee } from '../model/employee.entity'

export function mapEmployeeNoveltyToDto(novelty: EmployeeNovelty, options: EmployeeMapOptions): EmployeeNoveltyResponseDto {
  return {
    id: novelty.id,
    type: novelty.type,
    leaveType: novelty.leaveType,
    startDate: novelty.startDate,
    endDate: novelty.endDate,
    previousStatus: novelty.previousStatus,
    newStatus: novelty.newStatus,
    // Oculta montos salariales sin permiso de escritura
    previousValue: options.includeSalary ? novelty.previousValue : stripSalary(novelty.previousValue),
    newValue: options.includeSalary ? novelty.newValue : stripSalary(novelty.newValue),
    reason: novelty.reason,
    createdBy: novelty.createdBy,
    createdAt: novelty.createdAt
  }
}

export function mapEmployeeToDto(employee: Employee, options: EmployeeMapOptions): EmployeeResponseDto {
  const dto: EmployeeResponseDto = {
    id: employee.id,
    employeeCode: employee.employeeCode,
    userId: employee.userId,
    documentType: employee.documentType,
    documentNumber: employee.documentNumber,
    firstName: employee.firstName,
    lastName: employee.lastName,
    birthDate: employee.birthDate,
    sex: employee.sex,
    phone: employee.phone,
    personalEmail: employee.personalEmail,
    address: employee.address,
    emergencyContactName: employee.emergencyContactName,
    emergencyContactPhone: employee.emergencyContactPhone,
    emergencyContactRelationship: employee.emergencyContactRelationship,
    positionTitle: employee.positionTitle,
    positionCode: employee.positionCode,
    departmentId: employee.departmentId,
    departmentName: employee.department?.name ?? null,
    primaryFacilityId: employee.primaryFacilityId,
    primaryFacilityName: employee.primaryFacility?.name ?? null,
    contractType: employee.contractType,
    hireDate: employee.hireDate,
    terminationDate: employee.terminationDate,
    terminationReason: employee.terminationReason,
    workSchedule: employee.workSchedule,
    status: employee.status,
    profession: employee.profession,
    professionalLicenseNumber: employee.professionalLicenseNumber,
    professionalLicenseExpiresAt: employee.professionalLicenseExpiresAt,
    createdAt: employee.createdAt,
    updatedAt: employee.updatedAt
  }
  if (options.includeSalary) dto.baseSalary = employee.baseSalary
  if (employee.novelties) {
    dto.novelties = [...employee.novelties]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(novelty => mapEmployeeNoveltyToDto(novelty, options))
  }
  return dto
}

function stripSalary(value: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!value || !('baseSalary' in value)) return value
  const rest = { ...value }
  delete rest.baseSalary
  return rest
}
