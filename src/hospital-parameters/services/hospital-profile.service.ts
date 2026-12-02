import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { computeNitVerificationDigit, isValidNitVerificationDigit, parseNit } from 'src/payer/utils/nit.util'
import { DEFAULT_PROFILE_CHANGE_REASON } from '../constants/parameter.constants'
import { HospitalProfileRequestDto } from '../dto/request/parameter-request.dto'
import { ParameterActor } from '../interfaces/parameter.interface'
import { mapProfile } from '../mapper/parameter-response.mapper'
import { clean, isCode, Row } from './parameter-support'

/** Perfil institucional del hospital (uno por hospital) con historial inmutable de versiones. */
@Injectable()
export class HospitalProfileService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async get(actor: ParameterActor): Promise<Record<string, unknown>> {
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "hospital_profile" WHERE "tenant_id" = $1', [actor.tenantId])
    if (!rows.length) throw new NotFoundException('El hospital aún no registra su perfil institucional')
    return mapProfile(rows[0])
  }

  async history(actor: ParameterActor): Promise<Array<Record<string, unknown>>> {
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "hospital_profile_history" WHERE "tenant_id" = $1 ORDER BY "version" DESC', [
      actor.tenantId
    ])
    return rows.map(mapProfile)
  }

  async save(dto: HospitalProfileRequestDto, actor: ParameterActor): Promise<Record<string, unknown>> {
    const { nit, dv } = this.resolveNit(dto.nit, dto.verificationDigit)
    const timezone = this.resolveTimezone(dto.timezone)
    const data = {
      legalName: dto.legalName.trim(),
      tradeName: clean(dto.tradeName),
      nit,
      dv,
      repsCode: dto.repsCode,
      legalRepresentative: dto.legalRepresentative.trim(),
      address: dto.address.trim(),
      city: clean(dto.city),
      phone: dto.phone.trim(),
      email: clean(dto.email)?.toLowerCase() ?? null,
      timezone
    }
    if (!data.legalName || !data.legalRepresentative || !data.address)
      throw new BadRequestException('Razón social, representante y dirección son obligatorios')
    try {
      await this.auditService.audited(
        async manager => {
          const existing: Row[] = await manager.query('SELECT * FROM "hospital_profile" WHERE "tenant_id" = $1 FOR UPDATE', [actor.tenantId])
          const args = [
            data.legalName,
            data.tradeName,
            data.nit,
            data.dv,
            data.repsCode,
            data.legalRepresentative,
            data.address,
            data.city,
            data.phone,
            data.email,
            data.timezone
          ]
          if (!existing.length) {
            const reason = clean(dto.reason) ?? DEFAULT_PROFILE_CHANGE_REASON
            await manager.query(
              `INSERT INTO "hospital_profile" ("legal_name","trade_name","nit","nit_dv","reps_code","legal_representative","address","city","phone","email","timezone",
                                               "tenant_id","change_reason","updated_by")
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
              [...args, actor.tenantId, reason, actor.userId]
            )
            return { created: true, reason, changed: Object.keys(data) }
          }
          const reason = clean(dto.reason)
          if (!reason) throw new BadRequestException('El motivo es obligatorio al modificar el perfil institucional')
          const before = existing[0]
          const current = [
            before.legal_name,
            before.trade_name,
            before.nit,
            before.nit_dv,
            before.reps_code,
            before.legal_representative,
            before.address,
            before.city,
            before.phone,
            before.email,
            before.timezone
          ]
          const names = ['legalName', 'tradeName', 'nit', 'dv', 'repsCode', 'legalRepresentative', 'address', 'city', 'phone', 'email', 'timezone']
          const changed = names.filter((_, i) => current[i] !== args[i])
          if (!changed.length) throw new ConflictException('El perfil enviado es igual al vigente; no hay cambios que registrar')
          await manager.query(
            `UPDATE "hospital_profile" SET "legal_name"=$1,"trade_name"=$2,"nit"=$3,"nit_dv"=$4,"reps_code"=$5,"legal_representative"=$6,"address"=$7,"city"=$8,
                                           "phone"=$9,"email"=$10,"timezone"=$11,"change_reason"=$12,"updated_by"=$13 WHERE "tenant_id" = $14`,
            [...args, reason, actor.userId, actor.tenantId]
          )
          return { created: false, reason, changed }
        },
        result => ({
          action: result.created ? 'CREATE' : 'UPDATE',
          resourceType: 'hospital_profile',
          resourceId: actor.tenantId,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          afterSummary: { reason: result.reason, changed: result.changed, nit: `${nit}-${dv}`, timezone }
        })
      )
    } catch (error) {
      if (isCode(error, '23505')) throw new ConflictException('El NIT ya está registrado en la plataforma o el perfil se creó simultáneamente')
      if (isCode(error, '23514')) throw new BadRequestException('Algún dato del perfil no cumple el formato exigido')
      throw error
    }
    return this.get(actor)
  }

  private resolveNit(rawNit: string, rawDv?: string): { nit: string; dv: string } {
    const parsed = parseNit(rawNit)
    if (!/^\d{6,15}$/.test(parsed.nit)) throw new BadRequestException('NIT inválido: se esperan entre 6 y 15 dígitos')
    if (rawDv && parsed.verificationDigit && rawDv !== parsed.verificationDigit)
      throw new BadRequestException('El dígito de verificación no coincide con el del NIT')
    const dv = rawDv ?? parsed.verificationDigit
    if (!dv) throw new BadRequestException('El dígito de verificación del NIT es obligatorio')
    if (!isValidNitVerificationDigit(parsed.nit, dv)) {
      throw new BadRequestException(`Dígito de verificación del NIT inválido (esperado ${computeNitVerificationDigit(parsed.nit)})`)
    }
    return { nit: parsed.nit, dv }
  }

  /** Zona horaria IANA (Región/Ciudad o UTC); se guarda el identificador canónico. */
  private resolveTimezone(raw: string): string {
    const value = raw.trim()
    if (!/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)+$|^UTC$/i.test(value))
      throw new BadRequestException('Zona horaria inválida: use un identificador IANA, p. ej. America/Bogota')
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone
    } catch {
      throw new BadRequestException('Zona horaria inválida: use un identificador IANA, p. ej. America/Bogota')
    }
  }
}
