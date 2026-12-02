/**
 * Personas ficticias del hospital de demostración. Nombres, documentos, teléfonos y correos son inventados
 * (dominio reservado `.test`); cualquier parecido con personas reales es coincidencia.
 */

export const STAFF_PASSWORD = 'Hospital#2026'
export const PATIENT_PASSWORD = 'Paciente#2026'
export const PLATFORM_PASSWORD = 'Plataforma#2026'

export const TENANT = { slug: 'clinica-san-rafael', name: 'Clínica San Rafael' }
export const EMAIL_DOMAIN = 'sanrafael.test'

export type FacilityKey = 'PRINCIPAL' | 'NORTE'

export const FACILITIES: Record<FacilityKey, { code: string; name: string }> = {
  PRINCIPAL: { code: 'SR-PRINCIPAL', name: 'Clínica San Rafael — Sede Principal (Chapinero)' },
  NORTE: { code: 'SR-NORTE', name: 'Clínica San Rafael — Sede Norte (Usaquén)' }
}

export const DEPARTMENTS: Record<FacilityKey, Array<{ code: string; name: string }>> = {
  PRINCIPAL: [
    { code: 'ADM', name: 'Administración y gerencia' },
    { code: 'CEXT', name: 'Consulta externa' },
    { code: 'URG', name: 'Urgencias' },
    { code: 'HOSP', name: 'Hospitalización adultos' },
    { code: 'CIR', name: 'Cirugía y procedimientos' },
    { code: 'LAB', name: 'Laboratorio clínico' },
    { code: 'IMG', name: 'Imágenes diagnósticas' },
    { code: 'FARM', name: 'Servicio farmacéutico' },
    { code: 'FACT', name: 'Facturación y cartera' },
    { code: 'SIAU', name: 'Atención al usuario (SIAU)' },
    { code: 'TH', name: 'Talento humano' },
    { code: 'TI', name: 'Tecnología de la información' }
  ],
  NORTE: [
    { code: 'CEXT', name: 'Consulta externa' },
    { code: 'URG', name: 'Urgencias' },
    { code: 'LAB', name: 'Toma de muestras' },
    { code: 'FARM', name: 'Farmacia ambulatoria' }
  ]
}

export interface StaffSeed {
  key: string
  email: string
  firstName: string
  lastName: string
  /** Columna legacy users.role: solo admite doctor | nurse | patient. */
  userRole: 'doctor' | 'nurse'
  roleCode: string
  /** Sedes de trabajo (facility_assignments); para roles con alcance de sede también el ámbito del rol. */
  facilities: FacilityKey[]
  department: string
  position: string
  documentNumber: string
  sex: 'M' | 'F'
  birthDate: string
  phone: string
  hireDate: string
  contractType: 'termino_indefinido' | 'termino_fijo' | 'prestacion_servicios' | 'aprendiz_sena' | 'temporal'
  salary: number
  profession?: string
  license?: string
}

export const STAFF: StaffSeed[] = [
  { key: 'admin', email: `admin@${EMAIL_DOMAIN}`, firstName: 'Laura Patricia', lastName: 'Gómez Restrepo', userRole: 'doctor', roleCode: 'tenant_admin', facilities: ['PRINCIPAL', 'NORTE'], department: 'ADM', position: 'Gerente general', documentNumber: '52418730', sex: 'F', birthDate: '1975-02-11', phone: '3104567890', hireDate: '2015-01-15', contractType: 'termino_indefinido', salary: 18500000, profession: 'Administradora en salud' },
  { key: 'it', email: `ti@${EMAIL_DOMAIN}`, firstName: 'Sergio Andrés', lastName: 'Patiño Lozano', userRole: 'doctor', roleCode: 'it_security_admin', facilities: ['PRINCIPAL', 'NORTE'], department: 'TI', position: 'Jefe de TI', documentNumber: '80123456', sex: 'M', birthDate: '1986-06-03', phone: '3112345678', hireDate: '2019-03-01', contractType: 'termino_indefinido', salary: 9800000, profession: 'Ingeniero de sistemas' },
  { key: 'director', email: `director.medico@${EMAIL_DOMAIN}`, firstName: 'Ricardo Alberto', lastName: 'Vélez Ospina', userRole: 'doctor', roleCode: 'medical_director', facilities: ['PRINCIPAL', 'NORTE'], department: 'ADM', position: 'Director médico', documentNumber: '79654321', sex: 'M', birthDate: '1970-09-21', phone: '3157654321', hireDate: '2016-08-01', contractType: 'termino_indefinido', salary: 21000000, profession: 'Médico internista', license: 'RM-11-2034' },
  { key: 'physician1', email: `medico.general@${EMAIL_DOMAIN}`, firstName: 'Juan Pablo', lastName: 'Moreno Castillo', userRole: 'doctor', roleCode: 'physician', facilities: ['PRINCIPAL'], department: 'CEXT', position: 'Médico general', documentNumber: '1020734512', sex: 'M', birthDate: '1990-04-17', phone: '3001234567', hireDate: '2020-02-03', contractType: 'termino_indefinido', salary: 8200000, profession: 'Médico general', license: 'RM-25-77123' },
  { key: 'physician2', email: `medico.internista@${EMAIL_DOMAIN}`, firstName: 'Catalina', lastName: 'Rincón Ávila', userRole: 'doctor', roleCode: 'physician', facilities: ['PRINCIPAL', 'NORTE'], department: 'HOSP', position: 'Médico especialista en medicina interna', documentNumber: '1032456789', sex: 'F', birthDate: '1984-12-05', phone: '3012345678', hireDate: '2018-06-18', contractType: 'termino_indefinido', salary: 14500000, profession: 'Médica internista', license: 'RM-11-45890' },
  { key: 'physician3', email: `cirujano@${EMAIL_DOMAIN}`, firstName: 'Mauricio', lastName: 'Salazar Quintero', userRole: 'doctor', roleCode: 'physician', facilities: ['PRINCIPAL'], department: 'CIR', position: 'Médico especialista en cirugía general', documentNumber: '80456123', sex: 'M', birthDate: '1979-03-28', phone: '3023456789', hireDate: '2017-10-02', contractType: 'prestacion_servicios', salary: 16000000, profession: 'Cirujano general', license: 'RM-05-33671' },
  { key: 'headNurse', email: `jefe.enfermeria@${EMAIL_DOMAIN}`, firstName: 'Diana Marcela', lastName: 'Cortés Bermúdez', userRole: 'nurse', roleCode: 'head_nurse', facilities: ['PRINCIPAL'], department: 'HOSP', position: 'Jefe de enfermería', documentNumber: '52987654', sex: 'F', birthDate: '1982-07-14', phone: '3134567890', hireDate: '2016-04-11', contractType: 'termino_indefinido', salary: 6900000, profession: 'Enfermera profesional', license: 'ENF-11-9087' },
  { key: 'nurse', email: `enfermeria@${EMAIL_DOMAIN}`, firstName: 'Andrea Carolina', lastName: 'Ruiz Pineda', userRole: 'nurse', roleCode: 'nurse', facilities: ['PRINCIPAL'], department: 'HOSP', position: 'Enfermera profesional', documentNumber: '1019087654', sex: 'F', birthDate: '1993-10-30', phone: '3145678901', hireDate: '2021-01-18', contractType: 'termino_indefinido', salary: 4600000, profession: 'Enfermera profesional', license: 'ENF-11-14522' },
  { key: 'labTech', email: `laboratorio@${EMAIL_DOMAIN}`, firstName: 'Kevin Alexander', lastName: 'Mora Silva', userRole: 'doctor', roleCode: 'lab_technician', facilities: ['PRINCIPAL', 'NORTE'], department: 'LAB', position: 'Técnico de laboratorio clínico', documentNumber: '1014256378', sex: 'M', birthDate: '1996-01-09', phone: '3156789012', hireDate: '2022-03-07', contractType: 'termino_fijo', salary: 2900000, profession: 'Técnico en laboratorio clínico' },
  { key: 'labSupervisor', email: `bacteriologa@${EMAIL_DOMAIN}`, firstName: 'Paola Andrea', lastName: 'Henao Giraldo', userRole: 'doctor', roleCode: 'lab_supervisor', facilities: ['PRINCIPAL', 'NORTE'], department: 'LAB', position: 'Bacterióloga coordinadora', documentNumber: '43876512', sex: 'F', birthDate: '1985-05-19', phone: '3167890123', hireDate: '2018-09-03', contractType: 'termino_indefinido', salary: 5800000, profession: 'Bacterióloga', license: 'BAC-05-2231' },
  { key: 'hr', email: `talento.humano@${EMAIL_DOMAIN}`, firstName: 'Natalia', lastName: 'Bernal Acosta', userRole: 'doctor', roleCode: 'hr_manager', facilities: ['PRINCIPAL'], department: 'TH', position: 'Jefe de talento humano', documentNumber: '52678123', sex: 'F', birthDate: '1983-11-22', phone: '3178901234', hireDate: '2017-02-13', contractType: 'termino_indefinido', salary: 7400000, profession: 'Psicóloga organizacional' },
  { key: 'imaging', email: `radiologia@${EMAIL_DOMAIN}`, firstName: 'Hernán Darío', lastName: 'Castaño Arango', userRole: 'doctor', roleCode: 'imaging_technician', facilities: ['PRINCIPAL'], department: 'IMG', position: 'Médico radiólogo', documentNumber: '71234987', sex: 'M', birthDate: '1976-08-08', phone: '3189012345', hireDate: '2019-07-01', contractType: 'prestacion_servicios', salary: 15500000, profession: 'Médico radiólogo', license: 'RM-05-28764' },
  { key: 'pharmacist', email: `farmacia@${EMAIL_DOMAIN}`, firstName: 'Camilo Ernesto', lastName: 'Duarte Niño', userRole: 'doctor', roleCode: 'pharmacist', facilities: ['PRINCIPAL', 'NORTE'], department: 'FARM', position: 'Químico farmacéutico', documentNumber: '1018345672', sex: 'M', birthDate: '1989-02-25', phone: '3190123456', hireDate: '2020-11-09', contractType: 'termino_indefinido', salary: 6200000, profession: 'Químico farmacéutico', license: 'QF-11-5530' },
  { key: 'admissions', email: `admisiones@${EMAIL_DOMAIN}`, firstName: 'Yesica Lorena', lastName: 'Vargas Muñoz', userRole: 'doctor', roleCode: 'admissions', facilities: ['PRINCIPAL', 'NORTE'], department: 'CEXT', position: 'Auxiliar de admisiones', documentNumber: '1022987345', sex: 'F', birthDate: '1998-09-12', phone: '3201234567', hireDate: '2023-02-01', contractType: 'termino_fijo', salary: 2100000 },
  { key: 'billing', email: `facturacion@${EMAIL_DOMAIN}`, firstName: 'Óscar Iván', lastName: 'Rodríguez Peña', userRole: 'doctor', roleCode: 'billing_clerk', facilities: ['PRINCIPAL', 'NORTE'], department: 'FACT', position: 'Facturador', documentNumber: '79876543', sex: 'M', birthDate: '1987-12-01', phone: '3212345678', hireDate: '2019-05-20', contractType: 'termino_indefinido', salary: 2800000, profession: 'Tecnólogo en gestión administrativa' },
  { key: 'cashier', email: `caja@${EMAIL_DOMAIN}`, firstName: 'Marcela', lastName: 'Ortiz Galeano', userRole: 'doctor', roleCode: 'cashier', facilities: ['PRINCIPAL'], department: 'FACT', position: 'Cajera', documentNumber: '1030567812', sex: 'F', birthDate: '1995-04-04', phone: '3223456789', hireDate: '2022-08-16', contractType: 'termino_fijo', salary: 1950000 },
  { key: 'authorizations', email: `autorizaciones@${EMAIL_DOMAIN}`, firstName: 'Felipe', lastName: 'Ángel Montoya', userRole: 'doctor', roleCode: 'authorization_officer', facilities: ['PRINCIPAL'], department: 'FACT', position: 'Auxiliar de autorizaciones', documentNumber: '1016789234', sex: 'M', birthDate: '1994-06-27', phone: '3234567890', hireDate: '2021-09-01', contractType: 'termino_indefinido', salary: 2300000 },
  { key: 'receivables', email: `cartera@${EMAIL_DOMAIN}`, firstName: 'Gloria Esperanza', lastName: 'Jiménez Rivera', userRole: 'doctor', roleCode: 'accounts_receivable', facilities: ['PRINCIPAL'], department: 'FACT', position: 'Coordinadora de cartera', documentNumber: '51987234', sex: 'F', birthDate: '1972-03-15', phone: '3245678901', hireDate: '2014-07-07', contractType: 'termino_indefinido', salary: 5200000, profession: 'Contadora pública' },
  { key: 'claims', email: `auditoria.cuentas@${EMAIL_DOMAIN}`, firstName: 'Julián David', lastName: 'Cifuentes Rojas', userRole: 'doctor', roleCode: 'claims_auditor', facilities: ['PRINCIPAL'], department: 'FACT', position: 'Auditor de cuentas médicas', documentNumber: '80765432', sex: 'M', birthDate: '1981-10-10', phone: '3256789012', hireDate: '2018-01-22', contractType: 'termino_indefinido', salary: 7900000, profession: 'Médico auditor', license: 'RM-11-39821' },
  { key: 'contracts', email: `contratacion@${EMAIL_DOMAIN}`, firstName: 'Mónica Alejandra', lastName: 'Pardo Linares', userRole: 'doctor', roleCode: 'contracts_manager', facilities: ['PRINCIPAL'], department: 'ADM', position: 'Coordinadora de contratación', documentNumber: '52345987', sex: 'F', birthDate: '1980-01-31', phone: '3267890123', hireDate: '2017-05-02', contractType: 'termino_indefinido', salary: 8100000, profession: 'Abogada' },
  { key: 'siau', email: `siau@${EMAIL_DOMAIN}`, firstName: 'Liliana', lastName: 'Sánchez Fajardo', userRole: 'doctor', roleCode: 'patient_services', facilities: ['PRINCIPAL', 'NORTE'], department: 'SIAU', position: 'Profesional SIAU', documentNumber: '52123987', sex: 'F', birthDate: '1988-08-19', phone: '3278901234', hireDate: '2020-03-16', contractType: 'termino_indefinido', salary: 3900000, profession: 'Trabajadora social' },
  { key: 'quality', email: `calidad@${EMAIL_DOMAIN}`, firstName: 'Eduardo', lastName: 'Barrera Holguín', userRole: 'doctor', roleCode: 'quality_auditor', facilities: ['PRINCIPAL', 'NORTE'], department: 'ADM', position: 'Auditor médico de calidad', documentNumber: '79345678', sex: 'M', birthDate: '1974-05-06', phone: '3289012345', hireDate: '2016-11-14', contractType: 'termino_indefinido', salary: 9200000, profession: 'Médico auditor', license: 'RM-11-21876' }
]

export type PatientKey = 'p1' | 'p2' | 'p3' | 'p4' | 'p5' | 'p6' | 'p7' | 'p8'

export interface PatientSeed {
  key: PatientKey
  identificationType: string
  identification: string
  firstname: string
  middlename: string
  lastname: string
  secondlastname: string
  birthDate: string
  sex: 'M' | 'F'
  /** Correo del portal; null = paciente registrado por el personal, sin cuenta. */
  portalEmail: string | null
  phone: string
  location: string
  latitude: number
  longitude: number
  payer: string | null
  policyNumber?: string
  plan?: string
  emergencyContact: { name: string; relationship: string; phone: string }
}

export const PATIENTS: PatientSeed[] = [
  { key: 'p1', identificationType: 'cedula', identification: '79458123', firstname: 'Carlos', middlename: 'Andrés', lastname: 'Martínez', secondlastname: 'Rojas', birthDate: '1968-03-14', sex: 'M', portalEmail: 'carlos.martinez@pacientes.test', phone: '3105551201', location: 'Calle 63 # 9-45, Chapinero, Bogotá', latitude: 4.648283, longitude: -74.063425, payer: 'EPS-BA', policyNumber: 'BA-0079458123', plan: 'Plan de beneficios contributivo', emergencyContact: { name: 'Martha Lucía Rojas de Martínez', relationship: 'spouse', phone: '3105551202' } },
  { key: 'p2', identificationType: 'cedula', identification: '52789456', firstname: 'María', middlename: 'Fernanda', lastname: 'López', secondlastname: 'Castaño', birthDate: '1985-07-22', sex: 'F', portalEmail: 'maria.lopez@pacientes.test', phone: '3115551301', location: 'Carrera 15 # 85-20, Chicó, Bogotá', latitude: 4.668841, longitude: -74.054377, payer: 'EPS-BA', policyNumber: 'BA-0052789456', plan: 'Plan de beneficios contributivo', emergencyContact: { name: 'Héctor López Ramírez', relationship: 'parent', phone: '3115551302' } },
  { key: 'p3', identificationType: 'cedula', identification: '17234567', firstname: 'Jorge', middlename: 'Eliécer', lastname: 'Ramírez', secondlastname: 'Peña', birthDate: '1952-11-02', sex: 'M', portalEmail: 'jorge.ramirez@pacientes.test', phone: '3125551401', location: 'Calle 147 # 19-30, Cedritos, Bogotá', latitude: 4.728931, longitude: -74.045204, payer: 'EPS-CS', policyNumber: 'CS-0017234567', plan: 'Régimen subsidiado', emergencyContact: { name: 'Sandra Milena Ramírez Torres', relationship: 'child', phone: '3125551402' } },
  { key: 'p4', identificationType: 'cedula', identification: '1020456789', firstname: 'Ana', middlename: 'Lucía', lastname: 'Torres', secondlastname: 'Mejía', birthDate: '1993-01-30', sex: 'F', portalEmail: 'ana.torres@pacientes.test', phone: '3135551501', location: 'Carrera 7 # 127-15, Usaquén, Bogotá', latitude: 4.703512, longitude: -74.030187, payer: 'PREP-VP', policyNumber: 'VP-2024-118734', plan: 'Plan Oro familiar', emergencyContact: { name: 'Daniel Esteban Gutiérrez', relationship: 'partner', phone: '3135551502' } },
  { key: 'p5', identificationType: 'tarjeta_identidad', identification: '1011234567', firstname: 'Sofía', middlename: 'Valentina', lastname: 'Herrera', secondlastname: 'Díaz', birthDate: '2015-05-10', sex: 'F', portalEmail: null, phone: '3145551601', location: 'Calle 53 # 24-60, Galerías, Bogotá', latitude: 4.641873, longitude: -74.076302, payer: 'EPS-BA', policyNumber: 'BA-1011234567', plan: 'Beneficiaria — plan contributivo', emergencyContact: { name: 'Claudia Patricia Díaz Rueda', relationship: 'legal_guardian', phone: '3145551602' } },
  { key: 'p6', identificationType: 'cedula', identification: '80567234', firstname: 'Luis', middlename: 'Fernando', lastname: 'Cárdenas', secondlastname: 'Ortiz', birthDate: '1979-09-05', sex: 'M', portalEmail: null, phone: '3155551701', location: 'Avenida Boyacá # 64-12, Bogotá', latitude: 4.677912, longitude: -74.108745, payer: null, emergencyContact: { name: 'Rosa Elena Ortiz', relationship: 'parent', phone: '3155551702' } },
  { key: 'p7', identificationType: 'cedula', identification: '41678234', firstname: 'Gloria', middlename: 'Inés', lastname: 'Parra', secondlastname: 'Velásquez', birthDate: '1960-04-18', sex: 'F', portalEmail: 'gloria.parra@pacientes.test', phone: '3165551801', location: 'Calle 45 # 13-22, Teusaquillo, Bogotá', latitude: 4.632145, longitude: -74.067823, payer: 'EPS-CS', policyNumber: 'CS-0041678234', plan: 'Régimen subsidiado', emergencyContact: { name: 'Camilo Andrés Parra', relationship: 'child', phone: '3165551802' } },
  { key: 'p8', identificationType: 'ppt', identification: 'PPT6123987', firstname: 'Andrés', middlename: 'Felipe', lastname: 'Suárez', secondlastname: 'Molina', birthDate: '2001-12-01', sex: 'M', portalEmail: null, phone: '3175551901', location: 'Carrera 30 # 1-50, Santa Isabel, Bogotá', latitude: 4.601234, longitude: -74.098765, payer: null, emergencyContact: { name: 'Yolanda Molina', relationship: 'parent', phone: '3175551902' } }
]
