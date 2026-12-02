import { Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { applyRlsContext } from 'src/common/rls/rls-context.helper'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { EmailPreferenceResponseDto } from './dto/email-preference.dto'

interface PreferenceRow {
  email_opt_out: boolean
  updated_at: Date
}

/** Preferencia del paciente sobre los correos de resultados y citas (por hospital y cuenta del portal). */
@Injectable()
export class PatientEmailPreferenceService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async get(patient: PatientContext): Promise<EmailPreferenceResponseDto> {
    const rows: PreferenceRow[] = await this.dataSource.transaction(async manager => {
      await applyRlsContext(manager, { tenantId: patient.tenantId, userId: patient.userId })
      return manager.query(`SELECT "email_opt_out", "updated_at" FROM "patient_email_preferences" WHERE "tenant_id" = $1 AND "user_id" = $2`, [
        patient.tenantId,
        patient.userId
      ])
    })
    return toDto(rows[0])
  }

  async update(patient: PatientContext, emailOptOut: boolean): Promise<EmailPreferenceResponseDto> {
    let before: boolean | null = null
    const row = await this.auditService.audited(
      async manager => {
        await applyRlsContext(manager, { tenantId: patient.tenantId, userId: patient.userId })
        const current: PreferenceRow[] = await manager.query(
          `SELECT "email_opt_out", "updated_at" FROM "patient_email_preferences" WHERE "tenant_id" = $1 AND "user_id" = $2 FOR UPDATE`,
          [patient.tenantId, patient.userId]
        )
        before = current[0]?.email_opt_out ?? false
        const saved: PreferenceRow[] = await manager.query(
          `INSERT INTO "patient_email_preferences" ("tenant_id", "user_id", "email_opt_out") VALUES ($1, $2, $3)
           ON CONFLICT ("tenant_id", "user_id") DO UPDATE SET "email_opt_out" = EXCLUDED."email_opt_out", "updated_at" = now()
           RETURNING "email_opt_out", "updated_at"`,
          [patient.tenantId, patient.userId, emailOptOut]
        )
        return saved[0]
      },
      () => ({
        action: 'UPDATE',
        resourceType: 'patient_email_preference',
        resourceId: patient.userId,
        tenantId: patient.tenantId,
        actorUserId: patient.userId,
        beforeSummary: { emailOptOut: before },
        afterSummary: { emailOptOut }
      })
    )
    return toDto(row)
  }
}

function toDto(row: PreferenceRow | undefined): EmailPreferenceResponseDto {
  return { emailOptOut: row?.email_opt_out ?? false, updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null }
}
