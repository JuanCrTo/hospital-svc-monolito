import { EmployeeContractType, EmployeeStatus } from '../constants/employee.constants'

export interface EmployeeActor {
  userId: string
  tenantId: string
  facilityId: string | null
}

export interface EmployeeFilters {
  status?: EmployeeStatus
  departmentId?: string
  facilityId?: string
  contractType?: EmployeeContractType
  search?: string
}

export interface EmployeeMapOptions {
  includeSalary: boolean
}
