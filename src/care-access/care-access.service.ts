import { Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { IamAccessService } from 'src/iam/iam-access.service'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { DIRECT_RELATIONSHIP_DAYS, FACILITY_ACTIVITY_DAYS } from './care-access.constants'
import { CARE_RESOURCE_PATIENT_SQL, CareResource } from './care-resource.constants'

/**
 * Relación de atención: el profesional atiende o atendió al paciente (relación directa en cualquier
 * sede del hospital) o el paciente tiene actividad clínica reciente/activa en la sede actual del
 * profesional (hospitalizado, en urgencias, con órdenes o fórmulas pendientes de la sede).
 */
const CARE_RELATIONSHIP_SQL = `
  SELECT EXISTS (
    SELECT 1 FROM "appointments" WHERE "tenant_id" = $1 AND "patient_id" = $2 AND "provider_user_id" = $3
      AND "starts_at" >= now() - make_interval(days => $5)
    UNION ALL
    SELECT 1 FROM "encounters" WHERE "tenant_id" = $1 AND "patient_id" = $2 AND ($3 IN ("provider_user_id", "opened_by"))
      AND "opened_at" >= now() - make_interval(days => $5)
    UNION ALL
    SELECT 1 FROM "clinical_orders" WHERE "tenant_id" = $1 AND "patient_id" = $2 AND "ordered_by" = $3
      AND "requested_at" >= now() - make_interval(days => $5)
    UNION ALL
    SELECT 1 FROM "prescriptions" WHERE "tenant_id" = $1 AND "patient_id" = $2 AND "prescribed_by" = $3
      AND "created_at" >= now() - make_interval(days => $5)
    UNION ALL
    SELECT 1 FROM "admissions" WHERE "tenant_id" = $1 AND "patient_id" = $2 AND "admitted_by" = $3
      AND "admitted_at" >= now() - make_interval(days => $5)
    UNION ALL
    SELECT 1 FROM "emergency_visits" WHERE "tenant_id" = $1 AND "patient_id" = $2 AND "attending_user_id" = $3
      AND "arrival_at" >= now() - make_interval(days => $5)
    UNION ALL
    SELECT 1 FROM "procedures" WHERE "tenant_id" = $1 AND "patient_id" = $2
      AND $3 IN ("requested_by", "responsible_professional_id", "performed_by")
      AND "requested_at" >= now() - make_interval(days => $5)
    UNION ALL
    SELECT 1 FROM "referrals" WHERE "tenant_id" = $1 AND "patient_id" = $2 AND $3 IN ("referred_by", "decided_by")
      AND "created_at" >= now() - make_interval(days => $5)
    UNION ALL
    SELECT 1 FROM "follow_up_plans" WHERE "tenant_id" = $1 AND "patient_id" = $2 AND "responsible_user_id" = $3
      AND "status" IN ('activo', 'en_pausa')
    UNION ALL
    SELECT 1 FROM "follow_up_tasks" WHERE "tenant_id" = $1 AND "patient_id" = $2 AND "assigned_to" = $3
      AND "status" = 'pendiente'
    UNION ALL
    SELECT 1 FROM "admissions" WHERE $4::uuid IS NOT NULL AND "tenant_id" = $1 AND "patient_id" = $2
      AND "facility_id" = $4::uuid AND "status" = 'active'
    UNION ALL
    SELECT 1 FROM "emergency_visits" WHERE $4::uuid IS NOT NULL AND "tenant_id" = $1 AND "patient_id" = $2
      AND "facility_id" = $4::uuid AND "status" IN ('en_espera_triage', 'en_espera_atencion', 'en_atencion', 'en_observacion')
    UNION ALL
    SELECT 1 FROM "appointments" WHERE $4::uuid IS NOT NULL AND "tenant_id" = $1 AND "patient_id" = $2
      AND "facility_id" = $4::uuid AND "starts_at"::date BETWEEN current_date - 1 AND current_date + 1
    UNION ALL
    SELECT 1 FROM "clinical_orders" WHERE $4::uuid IS NOT NULL AND "tenant_id" = $1 AND "patient_id" = $2
      AND "facility_id" = $4::uuid AND "requested_at" >= now() - make_interval(days => $6)
    UNION ALL
    SELECT 1 FROM "encounters" WHERE $4::uuid IS NOT NULL AND "tenant_id" = $1 AND "patient_id" = $2
      AND "facility_id" = $4::uuid AND "status" = 'open'
    UNION ALL
    SELECT 1 FROM "procedures" WHERE $4::uuid IS NOT NULL AND "tenant_id" = $1 AND "patient_id" = $2
      AND "facility_id" = $4::uuid AND "status" IN ('solicitado', 'programado', 'en_curso', 'suspendido')
    UNION ALL
    SELECT 1 FROM "referrals" WHERE $4::uuid IS NOT NULL AND "tenant_id" = $1 AND "patient_id" = $2
      AND "target_facility_id" = $4::uuid AND "status" IN ('enviada', 'aceptada')
    UNION ALL
    SELECT 1 FROM "prescriptions" WHERE $4::uuid IS NOT NULL AND "tenant_id" = $1 AND "patient_id" = $2
      AND "facility_id" = $4::uuid AND "created_at" >= now() - make_interval(days => $6)
  ) AS related
`

@Injectable()
export class CareAccessService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly accessService: IamAccessService
  ) {}

  async hasPermission(ctx: AuthContext, permission: string): Promise<boolean> {
    if (!ctx.tenantId) return false
    const resolved = await this.accessService.resolve(ctx.userId, ctx.tenantId, ctx.facilityId ?? null)
    return resolved?.permissions.has(permission) ?? false
  }

  async hasCareRelationship(ctx: AuthContext, patientId: string): Promise<boolean> {
    const [row]: Array<{ related: boolean }> = await this.dataSource.query(CARE_RELATIONSHIP_SQL, [
      ctx.tenantId,
      patientId,
      ctx.userId,
      ctx.facilityId ?? null,
      DIRECT_RELATIONSHIP_DAYS,
      FACILITY_ACTIVITY_DAYS
    ])
    return row?.related === true
  }

  /** Paciente al que pertenece un recurso clínico (null si no existe en el hospital). */
  async resolvePatientId(resource: CareResource, resourceId: string, tenantId: string): Promise<string | null> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resourceId)) return null
    const [row]: Array<{ patient_id: string }> = await this.dataSource.query(CARE_RESOURCE_PATIENT_SQL[resource], [resourceId, tenantId])
    return row?.patient_id ?? null
  }
}
