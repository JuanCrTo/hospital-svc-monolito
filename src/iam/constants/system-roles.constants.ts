/** Roles gestionados por el sistema: no se pueden crear, editar ni reutilizar sus códigos desde la API de roles. */
export const TENANT_ADMIN_ROLE = {
  code: 'tenant_admin',
  name: 'Administrador del hospital',
  description: 'Rol de sistema con todos los permisos administrativos del tenant'
} as const

export const PATIENT_PORTAL_ROLE_CODE = 'patient_portal'

export const RESERVED_ROLE_CODES: string[] = [TENANT_ADMIN_ROLE.code, PATIENT_PORTAL_ROLE_CODE]

/** Permisos que nunca forman parte del rol administrador (son exclusivos del paciente). */
export const NON_ADMIN_PERMISSIONS: string[] = ['portal:access']
