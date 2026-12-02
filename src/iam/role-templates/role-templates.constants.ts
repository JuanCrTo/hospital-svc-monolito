/**
 * Catálogo de cargos del hospital → rol → permisos.
 * Fuente: "Modelo de Roles, Cargos y Permisos" en plataforma_integral_de_gesti_n_hospitalaria_his.md.
 * `tenant_admin` y `patient_portal` no están aquí porque son roles de sistema.
 */
export type RoleTemplateScope = 'tenant' | 'facility'

export interface RoleTemplate {
  code: string
  name: string
  description: string
  /** Alcance recomendado al asignarlo: todo el hospital o una sede concreta. */
  scope: RoleTemplateScope
  /** Cargos del hospital que suelen tener este rol. */
  positions: string[]
  permissions: string[]
}

export const ROLE_TEMPLATES: RoleTemplate[] = [
  {
    code: 'it_security_admin',
    name: 'Administrador de TI y seguridad',
    description: 'Gestiona usuarios, roles, sedes y departamentos; consulta la auditoría',
    scope: 'tenant',
    positions: ['Jefe de TI', 'Oficial de seguridad de la información'],
    permissions: [
      'tenant:read',
      'facility:read',
      'facility:write',
      'department:read',
      'department:write',
      'role:read',
      'role:write',
      'membership:read',
      'membership:write',
      'user:read',
      'user:write',
      'audit:read',
      'contact:read',
      'contact:write',
      'audit:export',
      'room:read',
      'room:write'
    ]
  },
  {
    code: 'medical_director',
    name: 'Director médico',
    description: 'Supervisión clínica, directorio médico y especialidades',
    scope: 'tenant',
    positions: ['Director médico', 'Director científico', 'Coordinador médico'],
    permissions: [
      'clinical:close_any',
      'patient:read',
      'clinical:read',
      'order:read',
      'result:read',
      'attachment:read',
      'prescription:read',
      'admission:read',
      'bed:read',
      'nursing:read',
      'specialty:read',
      'specialty:write',
      'provider:read',
      'provider:write',
      'appointment:read',
      'authorization:read',
      'document:read',
      'audit:read',
      'background:read',
      'allergy:read',
      'referral:read',
      'procedure:read',
      'emergency:read',
      'followup:read',
      'lab:read',
      'employee:read',
      'shift:read',
      'shift:approve',
      'patient:access_all',
      'room:read',
      'room:write',
      'room:manage_status'
    ]
  },
  {
    code: 'physician',
    name: 'Médico',
    description: 'Atención clínica: historia, órdenes, prescripción y hospitalización',
    scope: 'facility',
    positions: ['Médico general', 'Médico especialista', 'Odontólogo'],
    permissions: [
      'patient:read',
      'patient:write',
      'appointment:read',
      'clinical:read',
      'clinical:write',
      'order:read',
      'order:write',
      'result:read',
      'attachment:read',
      'attachment:write',
      'prescription:read',
      'prescription:write',
      'medication:read',
      'admission:read',
      'admission:write',
      'bed:read',
      'nursing:read',
      'document:read',
      'document:write',
      'document:void',
      'authorization:read',
      'authorization:write',
      'specialty:read',
      'provider:read',
      'background:read',
      'background:write',
      'allergy:read',
      'allergy:write',
      'referral:read',
      'referral:write',
      'procedure:read',
      'procedure:write',
      'emergency:read',
      'emergency:write',
      'followup:read',
      'followup:write',
      'lab:read',
      'room:read'
    ]
  },
  {
    code: 'head_nurse',
    name: 'Jefe de enfermería',
    description: 'Coordina hospitalización, camas y enfermería de la sede',
    scope: 'facility',
    positions: ['Jefe de enfermería', 'Coordinador de hospitalización'],
    permissions: [
      'patient:read',
      'clinical:read',
      'clinical:write',
      'nursing:read',
      'nursing:write',
      'bed:read',
      'bed:write',
      'admission:read',
      'admission:write',
      'prescription:read',
      'medication:read',
      'order:read',
      'result:read',
      'document:read',
      // Carga en piso consentimientos firmados y soportes; anular queda en médico/admisiones (document:void).
      'document:write',
      'background:read',
      'allergy:read',
      'allergy:write',
      'referral:read',
      'procedure:read',
      'emergency:read',
      'emergency:write',
      'triage:write',
      'followup:read',
      'followup:write',
      'room:read',
      'room:manage_status',
      'shift:read',
      'shift:write'
    ]
  },
  {
    code: 'nurse',
    name: 'Enfermería',
    description: 'Signos vitales, notas de enfermería y administración de medicamentos',
    scope: 'facility',
    positions: ['Enfermero(a) profesional', 'Auxiliar de enfermería'],
    permissions: [
      'patient:read',
      'clinical:read',
      'clinical:write',
      'nursing:read',
      'nursing:write',
      'bed:read',
      'admission:read',
      'prescription:read',
      'medication:read',
      'result:read',
      'background:read',
      'allergy:read',
      'allergy:write',
      'procedure:read',
      'emergency:read',
      'triage:write',
      'followup:read',
      'followup:write'
    ]
  },
  {
    code: 'lab_technician',
    name: 'Laboratorio clínico',
    description: 'Procesa órdenes de laboratorio y registra resultados',
    scope: 'facility',
    positions: ['Auxiliar de laboratorio clínico', 'Técnico de laboratorio'],
    permissions: [
      'patient:read',
      'order:read',
      'order:write',
      'result:read',
      'result:write',
      'attachment:read',
      'attachment:write',
      'lab:read',
      'lab:write'
    ]
  },
  {
    code: 'lab_supervisor',
    name: 'Bacteriólogo validador',
    description: 'Gestiona el catálogo del laboratorio y valida resultados (no puede validar los que él mismo registró)',
    scope: 'facility',
    positions: ['Bacteriólogo(a)', 'Coordinador(a) de laboratorio clínico'],
    permissions: [
      'patient:read',
      'order:read',
      'order:write',
      'result:read',
      'result:write',
      'attachment:read',
      'attachment:write',
      'lab:read',
      'lab:write',
      'lab:validate'
    ]
  },
  {
    code: 'hr_manager',
    name: 'Talento humano',
    description: 'Fichas de empleados, novedades laborales, vinculaciones y retiros',
    scope: 'tenant',
    positions: ['Jefe de talento humano', 'Auxiliar de nómina y personal'],
    permissions: [
      'employee:read',
      'employee:write',
      'department:read',
      'facility:read',
      'membership:read',
      'role:read',
      'shift:read',
      'shift:write',
      'shift:approve'
    ]
  },
  {
    code: 'imaging_technician',
    name: 'Imágenes diagnósticas',
    description: 'Realiza e informa estudios de imagen',
    scope: 'facility',
    positions: ['Médico radiólogo', 'Tecnólogo en imágenes diagnósticas'],
    permissions: ['patient:read', 'order:read', 'order:write', 'result:read', 'result:write', 'attachment:read', 'attachment:write']
  },
  {
    code: 'pharmacist',
    name: 'Farmacia',
    description: 'Catálogo de medicamentos, inventario y dispensación',
    scope: 'facility',
    positions: ['Químico farmacéutico', 'Regente de farmacia'],
    permissions: [
      'patient:read',
      'prescription:read',
      'medication:read',
      'medication:write',
      'inventory:read',
      'inventory:write',
      'inventory:approve',
      'dispensing:write',
      'allergy:read'
    ]
  },
  {
    code: 'admissions',
    name: 'Admisiones',
    description: 'Registro de pacientes, citas, documentos y radicación de autorizaciones',
    scope: 'facility',
    positions: ['Auxiliar de admisiones', 'Recepción', 'Call center'],
    permissions: [
      'patient:read',
      'patient:write',
      'appointment:read',
      'appointment:write',
      'specialty:read',
      'provider:read',
      'admission:read',
      'bed:read',
      'document:read',
      'document:write',
      'document:void',
      'authorization:read',
      'authorization:write',
      'contact:read',
      'emergency:read',
      'emergency:write',
      'referral:read',
      'payer:read',
      'appointment:manage',
      'room:read'
    ]
  },
  {
    code: 'billing_clerk',
    name: 'Facturación',
    description: 'Emite y anula facturas y registra pagos',
    scope: 'tenant',
    positions: ['Facturador(a)', 'Auxiliar de facturación'],
    permissions: [
      'patient:read',
      'appointment:read',
      'billing:read',
      'billing:write',
      'payment:write',
      'authorization:read',
      'document:read',
      'payer:read',
      'agreement:read',
      'receivable:read',
      'claims:read'
    ]
  },
  {
    code: 'cashier',
    name: 'Caja',
    description: 'Recaudo en ventanilla',
    scope: 'facility',
    positions: ['Cajero(a)'],
    permissions: ['patient:read', 'billing:read', 'payment:write']
  },
  {
    code: 'authorization_officer',
    name: 'Autorizaciones',
    description: 'Gestiona y decide autorizaciones ante EPS/aseguradoras',
    scope: 'tenant',
    positions: ['Auxiliar de autorizaciones'],
    permissions: [
      'patient:read',
      'order:read',
      'document:read',
      // Carga soportes de autorización/remisión y carné EPS; no anula (document:void).
      'document:write',
      'billing:read',
      'authorization:read',
      'authorization:write',
      'referral:read',
      'procedure:read',
      'payer:read',
      'agreement:read'
    ]
  },
  {
    code: 'accounts_receivable',
    name: 'Cartera',
    description: 'Estado de cartera por edades, gestión de cobro y acuerdos de pago',
    scope: 'tenant',
    positions: ['Coordinador(a) de cartera', 'Auxiliar de cartera', 'Gestor(a) de cobro'],
    permissions: ['patient:read', 'billing:read', 'payer:read', 'agreement:read', 'receivable:read', 'receivable:write', 'claims:read']
  },
  {
    code: 'claims_auditor',
    name: 'Auditoría de cuentas médicas',
    description: 'Radicación ante EPS, glosas, respuestas y conciliación',
    scope: 'tenant',
    positions: ['Auditor(a) de cuentas médicas', 'Profesional de glosas y radicación'],
    permissions: [
      'patient:read',
      'billing:read',
      'payer:read',
      'agreement:read',
      'authorization:read',
      'document:read',
      'claims:read',
      'claims:write',
      'claims:respond'
    ]
  },
  {
    code: 'contracts_manager',
    name: 'Contratación',
    description: 'Pagadores (EPS/aseguradoras) y convenios con sus tarifas',
    scope: 'tenant',
    positions: ['Coordinador(a) de contratación', 'Profesional de convenios'],
    permissions: ['payer:read', 'payer:write', 'agreement:read', 'agreement:write', 'billing:read']
  },
  {
    code: 'patient_services',
    name: 'Atención al usuario (SIAU)',
    description: 'PQRS, notificaciones y canales de contacto',
    scope: 'tenant',
    positions: ['Profesional SIAU', 'Trabajo social'],
    permissions: [
      'patient:read',
      'appointment:read',
      'pqrs:read',
      'pqrs:write',
      'notification:write',
      'contact:read',
      'contact:write',
      'document:read',
      'room:read'
    ]
  },
  {
    code: 'quality_auditor',
    name: 'Auditoría y calidad',
    description: 'Consulta de solo lectura para control interno y auditoría médica',
    scope: 'tenant',
    positions: ['Control interno', 'Calidad', 'Auditor médico'],
    permissions: [
      'audit:read',
      'patient:read',
      'clinical:read',
      'order:read',
      'result:read',
      'prescription:read',
      'admission:read',
      'billing:read',
      'authorization:read',
      'pqrs:read',
      'membership:read',
      'role:read',
      'background:read',
      'allergy:read',
      'referral:read',
      'procedure:read',
      'emergency:read',
      'followup:read',
      'lab:read',
      'audit:export',
      'claims:read',
      'receivable:read',
      'agreement:read',
      'payer:read',
      'patient:access_all'
    ]
  }
]

// ── Nómina (payroll): permisos y plantillas ─────────────────────────────────
// Separación de funciones: quien liquida (payroll:write) ≠ quien aprueba (payroll:approve) ≠ quien paga (payroll:pay).
// Ver SEPARATION_OF_DUTIES_RULES. Todo empleado puede consultar SUS colillas con payroll:self.
ROLE_TEMPLATES.find(template => template.code === 'hr_manager')?.permissions.push('payroll:read', 'payroll:write', 'payroll:config')
ROLE_TEMPLATES.push(
  {
    code: 'payroll_approver',
    name: 'Contabilidad de nómina',
    description: 'Revisa y aprueba la nómina liquidada, la cierra y consulta los costos laborales',
    scope: 'tenant',
    positions: ['Contador', 'Director financiero'],
    permissions: ['payroll:read', 'payroll:approve', 'employee:read', 'department:read']
  },
  {
    code: 'payroll_treasury',
    name: 'Tesorería de nómina',
    description: 'Marca como pagada la nómina aprobada',
    scope: 'tenant',
    positions: ['Tesorero', 'Auxiliar de tesorería'],
    permissions: ['payroll:read', 'payroll:pay']
  }
)
for (const template of ROLE_TEMPLATES) {
  if (!template.permissions.includes('payroll:self')) template.permissions.push('payroll:self')
}

// ── Proveedores: permisos y plantillas ──────────────────────────────────────
// Separación de funciones: quien administra el catálogo (supplier:write) ≠ quien maneja los datos bancarios (supplier:banking).
ROLE_TEMPLATES.find(template => template.code === 'contracts_manager')?.permissions.push('supplier:read', 'supplier:write', 'supplier:evaluate')
ROLE_TEMPLATES.push(
  {
    code: 'supplier_manager',
    name: 'Gestión de proveedores',
    description: 'Administra el catálogo de proveedores, sus documentos y evaluaciones; activa, inactiva y bloquea',
    scope: 'tenant',
    positions: ['Coordinador(a) de compras', 'Jefe de abastecimiento'],
    permissions: ['supplier:read', 'supplier:write', 'supplier:status', 'supplier:evaluate']
  },
  {
    code: 'supplier_treasury',
    name: 'Tesorería de proveedores',
    description: 'Registra y consulta los datos bancarios de los proveedores (lectura auditada)',
    scope: 'tenant',
    positions: ['Tesorero', 'Auxiliar de tesorería'],
    permissions: ['supplier:read', 'supplier:banking']
  }
)

// ── Equipos médicos (equipment): permisos y plantillas ──────────────────────
// Separación de funciones: quien registra/traslada (equipment:write) ≠ quien da de baja (equipment:decommission).
for (const [code, perms] of [
  ['medical_director', ['equipment:read', 'equipment:write', 'equipment:decommission']],
  ['head_nurse', ['equipment:read', 'equipment:write']],
  ['it_security_admin', ['equipment:read']],
  ['physician', ['equipment:read']],
  ['nurse', ['equipment:read']],
  ['quality_auditor', ['equipment:read']]
] as Array<[string, string[]]>) {
  ROLE_TEMPLATES.find(template => template.code === code)?.permissions.push(...perms)
}
ROLE_TEMPLATES.push({
  code: 'biomedical_engineer',
  name: 'Ingeniería biomédica',
  description: 'Hoja de vida de equipos médicos, ubicación, traslados y calibraciones (no da de baja)',
  scope: 'facility',
  positions: ['Ingeniero biomédico', 'Técnico biomédico'],
  permissions: ['equipment:read', 'equipment:write', 'room:read', 'payroll:self']
})

// ── Reportes gerenciales: report:read (cifras operativas) y report:financial (dinero y salarios) ─────────
// Gerencia ve todo; las áreas ven su operación sin dinero salvo contabilidad de nómina.
for (const code of ['medical_director', 'quality_auditor', 'hr_manager', 'pharmacist']) {
  ROLE_TEMPLATES.find(template => template.code === code)?.permissions.push('report:read')
}
ROLE_TEMPLATES.find(template => template.code === 'payroll_approver')?.permissions.push('report:read', 'report:financial')

// ── Dashboard administrativo (solo lectura, sin datos clínicos ni dinero): TI/seguridad, gerencia y calidad ──
for (const code of ['it_security_admin', 'quality_auditor']) {
  ROLE_TEMPLATES.find(template => template.code === code)?.permissions.push('admin_dashboard:read')
}
ROLE_TEMPLATES.push({
  code: 'executive_manager',
  name: 'Gerencia',
  description: 'Tablero ejecutivo y reportes gerenciales asistenciales, financieros, logísticos y de talento humano (solo lectura)',
  scope: 'tenant',
  positions: ['Gerente general', 'Gerente administrativo', 'Director financiero'],
  permissions: ['report:read', 'report:financial', 'admin_dashboard:read', 'facility:read', 'department:read']
})

// ── Mantenimiento de equipos: permisos y plantillas ─────────────────────────
// Separación de funciones: quien ejecuta (maintenance:write) ≠ quien aprueba el costo alto (maintenance:approve).
// Cualquier cargo puede solicitar un correctivo (maintenance:request) y ver sus solicitudes.
ROLE_TEMPLATES.push(
  {
    code: 'biomedical_technician',
    name: 'Ingeniería biomédica y mantenimiento',
    description: 'Planifica y ejecuta el mantenimiento preventivo y correctivo de los equipos médicos',
    scope: 'facility',
    positions: ['Ingeniero biomédico', 'Técnico de mantenimiento'],
    permissions: ['maintenance:read', 'maintenance:write']
  },
  {
    code: 'maintenance_approver',
    name: 'Aprobación de costos de mantenimiento',
    description: 'Aprueba los costos altos de mantenimiento y fija el tope de aprobación',
    scope: 'tenant',
    positions: ['Director administrativo', 'Jefe de mantenimiento'],
    permissions: ['maintenance:read', 'maintenance:approve']
  }
)
for (const template of ROLE_TEMPLATES) {
  if (!template.permissions.includes('maintenance:request')) template.permissions.push('maintenance:request')
  // Consulta de mantenimiento para los cargos que la migración 20261118200000 ya habilitó (deben coincidir).
  if (['it_security_admin', 'medical_director', 'head_nurse'].includes(template.code) && !template.permissions.includes('maintenance:read'))
    template.permissions.push('maintenance:read')
}

// ── Compras (purchasing): quien solicita/crea (purchase:write) ≠ quien aprueba (purchase:approve) ≠ quien recibe (purchase:receive) ──
ROLE_TEMPLATES.find(template => template.code === 'pharmacist')?.permissions.push('purchase:read', 'purchase:write')
ROLE_TEMPLATES.find(template => template.code === 'medical_director')?.permissions.push('purchase:read')
ROLE_TEMPLATES.push(
  {
    code: 'purchasing_buyer',
    name: 'Compras',
    description: 'Crea solicitudes y órdenes de compra a proveedores activos, las anula o cierra y consulta indicadores',
    scope: 'facility',
    positions: ['Jefe de compras', 'Comprador'],
    permissions: ['purchase:read', 'purchase:write', 'supplier:read', 'medication:read']
  },
  {
    code: 'purchasing_approver',
    name: 'Aprobación de compras',
    description: 'Aprueba o rechaza órdenes de compra y define el tope de segunda aprobación y los impuestos',
    scope: 'tenant',
    positions: ['Director financiero', 'Gerente administrativo'],
    permissions: ['purchase:read', 'purchase:approve', 'supplier:read']
  },
  {
    code: 'warehouse_receiver',
    name: 'Almacén',
    description: 'Recibe la mercancía de las órdenes aprobadas; los medicamentos entran al inventario con su costo',
    scope: 'facility',
    positions: ['Almacenista', 'Auxiliar de almacén'],
    permissions: ['purchase:read', 'purchase:receive', 'medication:read', 'inventory:read']
  }
)

// ── Configuración de servicios y módulos: permisos y plantillas ─────────────
// Solo la dirección médica (y el administrador del hospital, rol de sistema) configura; TI y calidad consultan.
for (const [code, perms] of [
  ['medical_director', ['service_config:read', 'service_config:write']],
  ['it_security_admin', ['service_config:read']],
  ['quality_auditor', ['service_config:read']]
] as Array<[string, string[]]>) {
  ROLE_TEMPLATES.find(template => template.code === code)?.permissions.push(...perms)
}

// ── Indicadores de gestión: quien define metas (indicator:write) ≠ quien calcula (indicator:run) ──
for (const code of ['medical_director', 'executive_manager', 'quality_auditor']) {
  ROLE_TEMPLATES.find(template => template.code === code)?.permissions.push('indicator:read')
}
ROLE_TEMPLATES.find(template => template.code === 'executive_manager')?.permissions.push('indicator:write')
ROLE_TEMPLATES.find(template => template.code === 'quality_auditor')?.permissions.push('indicator:run')

// ── Catálogos administrativos: lectura para todos los cargos; escritura solo para quien administra catálogos ──
for (const template of ROLE_TEMPLATES) {
  if (!template.permissions.includes('catalog:read')) template.permissions.push('catalog:read')
}
ROLE_TEMPLATES.push({
  code: 'catalog_manager',
  name: 'Administración de catálogos',
  description: 'Crea tipos propios, agrega, modifica, inactiva e importa ítems de los catálogos administrativos',
  scope: 'tenant',
  positions: ['Coordinador(a) administrativo', 'Analista de datos maestros'],
  permissions: ['catalog:read', 'catalog:write']
})

// ── Parámetros del hospital: quien configura (parameter:write) ≠ quien aprueba los cambios sensibles (parameter:approve) ──
for (const code of ['medical_director', 'quality_auditor', 'hr_manager']) {
  ROLE_TEMPLATES.find(template => template.code === code)?.permissions.push('parameter:read')
}
ROLE_TEMPLATES.push(
  {
    code: 'hospital_configurator',
    name: 'Configuración institucional',
    description: 'Define parámetros del hospital y por sede, propone cambios de parámetros sensibles y edita el perfil institucional',
    scope: 'tenant',
    positions: ['Coordinador(a) administrativo', 'Analista de configuración'],
    permissions: ['parameter:read', 'parameter:write']
  },
  {
    code: 'parameter_approver',
    name: 'Aprobación de parámetros sensibles',
    description: 'Aprueba o rechaza los cambios de parámetros sensibles propuestos por otra persona',
    scope: 'tenant',
    positions: ['Gerente general', 'Director administrativo'],
    permissions: ['parameter:read', 'parameter:approve']
  }
)
