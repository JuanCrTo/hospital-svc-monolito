import { Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { PortalSectionsResponseDto } from './portal-sections-response.dto'

/**
 * Solo `EXISTS` (sin traer filas), acotados a tenant + paciente de la sesión. Los criterios
 * replican lo que muestran las pantallas del portal para no ocultar nada con contenido:
 * - Facturación: el portal lista facturas `bill_to = 'patient'` excepto borradores.
 * - Autorizaciones: cualquier solicitud propia, o cobertura activa (derecho a solicitarlas).
 */
const SECTIONS_SQL = `
  SELECT
    EXISTS (SELECT 1 FROM "invoices" i
            WHERE i."tenant_id" = $1 AND i."patient_id" = $2 AND i."bill_to" = 'patient' AND i."status" <> 'draft') AS has_invoices,
    EXISTS (SELECT 1 FROM "service_authorizations" a
            WHERE a."tenant_id" = $1 AND a."patient_id" = $2) AS has_authorizations,
    EXISTS (SELECT 1 FROM "insurance_coverages" c
            WHERE c."tenant_id" = $1 AND c."patient_id" = $2 AND c."is_active" = true) AS has_coverage
`

@Injectable()
export class PortalSectionsService {
  constructor(private readonly dataSource: DataSource) {}

  async forPatient(patient: PatientContext): Promise<PortalSectionsResponseDto> {
    const [row] = await this.dataSource.query(SECTIONS_SQL, [patient.tenantId, patient.patientId])
    const hasCoverage = Boolean(row?.has_coverage)
    return {
      billing: Boolean(row?.has_invoices),
      authorizations: hasCoverage || Boolean(row?.has_authorizations),
      hasCoverage
    }
  }
}
