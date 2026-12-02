export const EMPLOYEE_DOCUMENT_TYPES = ['CC', 'CE', 'PA', 'PEP', 'PPT', 'TI', 'NIT'] as const
export type EmployeeDocumentType = (typeof EMPLOYEE_DOCUMENT_TYPES)[number]

export const EMPLOYEE_SEXES = ['M', 'F', 'I'] as const
export type EmployeeSex = (typeof EMPLOYEE_SEXES)[number]

export const EMPLOYEE_CONTRACT_TYPES = ['termino_indefinido', 'termino_fijo', 'prestacion_servicios', 'aprendiz_sena', 'temporal'] as const
export type EmployeeContractType = (typeof EMPLOYEE_CONTRACT_TYPES)[number]

export const EMPLOYEE_WORK_SCHEDULES = ['tiempo_completo', 'medio_tiempo', 'por_horas'] as const
export type EmployeeWorkSchedule = (typeof EMPLOYEE_WORK_SCHEDULES)[number]

export const EMPLOYEE_STATUSES = ['activo', 'en_licencia', 'vacaciones', 'suspendido', 'retirado'] as const
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number]

export const EMPLOYEE_NOVELTY_TYPES = [
  'cambio_cargo',
  'cambio_departamento',
  'cambio_sede',
  'cambio_salario',
  'licencia',
  'vacaciones',
  'suspension',
  'reintegro',
  'retiro'
] as const
export type EmployeeNoveltyType = (typeof EMPLOYEE_NOVELTY_TYPES)[number]

export const EMPLOYEE_LEAVE_TYPES = ['maternidad', 'paternidad', 'incapacidad', 'no_remunerada'] as const
export type EmployeeLeaveType = (typeof EMPLOYEE_LEAVE_TYPES)[number]

/** Estado resultante de cada novedad (null = no cambia el estado). */
export const EMPLOYEE_NOVELTY_STATUS: Record<EmployeeNoveltyType, EmployeeStatus | null> = {
  cambio_cargo: null,
  cambio_departamento: null,
  cambio_sede: null,
  cambio_salario: null,
  licencia: 'en_licencia',
  vacaciones: 'vacaciones',
  suspension: 'suspendido',
  reintegro: 'activo',
  retiro: 'retirado'
}

/** Novedades que exigen rango de fechas. */
export const EMPLOYEE_PERIOD_NOVELTIES: EmployeeNoveltyType[] = ['licencia', 'vacaciones', 'suspension']

export const EMPLOYEE_SEQUENCE_SCOPE = 'employee'
export const EMPLOYEE_SEQUENCE_PERIOD = 'all'
export const EMPLOYEE_CODE_PREFIX = 'EMP'
export const EMPLOYEE_CODE_PADDING = 6
export const EMPLOYEE_LICENSE_EXPIRY_WINDOW_DAYS = 60

export const EMPLOYEE_PERMISSIONS = { READ: 'employee:read', WRITE: 'employee:write' } as const
