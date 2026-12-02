/**
 * Combinaciones de permisos que un mismo usuario no puede acumular (separación de funciones).
 * Solo se exceptúa el rol de sistema `tenant_admin`, que por diseño tiene todos los permisos.
 */
export interface SeparationOfDutiesRule {
  code: string
  permissions: [string, string]
  reason: string
}

export const SEPARATION_OF_DUTIES_RULES: SeparationOfDutiesRule[] = [
  {
    code: 'prescribe_vs_dispense',
    permissions: ['prescription:write', 'dispensing:write'],
    reason: 'Quien prescribe medicamentos no puede dispensarlos'
  },
  {
    code: 'bill_vs_authorize',
    permissions: ['billing:write', 'authorization:write'],
    reason: 'Quien factura no puede radicar ni decidir las autorizaciones de lo que cobra'
  },
  {
    code: 'bill_vs_respond_glosas',
    permissions: ['billing:write', 'claims:respond'],
    reason: 'Quien emite las facturas no puede responder las glosas sobre ellas'
  },
  {
    code: 'payroll_liquidate_vs_approve',
    permissions: ['payroll:write', 'payroll:approve'],
    reason: 'Quien liquida la nómina no puede aprobarla'
  },
  {
    code: 'maintenance_execute_vs_approve',
    permissions: ['maintenance:write', 'maintenance:approve'],
    reason: 'Quien ejecuta el mantenimiento no puede aprobar su propio costo alto'
  },
  {
    code: 'payroll_approve_vs_pay',
    permissions: ['payroll:approve', 'payroll:pay'],
    reason: 'Quien aprueba la nómina no puede marcarla como pagada'
  },
  {
    code: 'supplier_catalog_vs_banking',
    permissions: ['supplier:write', 'supplier:banking'],
    reason: 'Quien administra el catálogo de proveedores no puede manejar sus datos bancarios'
  },
  {
    code: 'purchase_create_vs_approve',
    permissions: ['purchase:write', 'purchase:approve'],
    reason: 'Quien crea las órdenes de compra no puede aprobarlas'
  },
  {
    code: 'purchase_approve_vs_receive',
    permissions: ['purchase:approve', 'purchase:receive'],
    reason: 'Quien aprueba las órdenes de compra no puede recibir la mercancía'
  },
  {
    code: 'parameter_propose_vs_approve',
    permissions: ['parameter:write', 'parameter:approve'],
    reason: 'Quien propone el cambio de un parámetro sensible no puede aprobarlo'
  }
]
