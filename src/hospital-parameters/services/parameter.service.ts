import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DataSource, EntityManager } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import {
  CreateParameterDefinitionRequestDto,
  EffectiveParameterQueryRequestDto,
  ParameterDefinitionQueryRequestDto,
  ParameterValuesQueryRequestDto,
  SetParameterValueRequestDto,
  UpdateParameterDefinitionRequestDto
} from '../dto/request/parameter-request.dto'
import { ParameterActor } from '../interfaces/parameter.interface'
import { KNOWN_INT_PARAMETERS, KnownIntParameter } from '../constants/known-parameters.constants'
import { mapDefinition, mapEffective, mapValue } from '../mapper/parameter-response.mapper'
import { assertFacilityAccess, clean, conflict, isCode, jsonParam, LOCK_SQL, Row } from './parameter-support'

/** Resolución sede → hospital → defecto con vigencia (solo cuentan las versiones ya vigentes). */
const EFFECTIVE_SQL = `
  SELECT d."id", d."code", d."name", d."value_type", d."scope", d."is_sensitive", d."default_value",
         f."value" AS f_value, f."version" AS f_version, f."effective_from" AS f_from,
         h."value" AS h_value, h."version" AS h_version, h."effective_from" AS h_from
  FROM "parameter_definitions" d
  LEFT JOIN LATERAL (
    SELECT v."value", v."version", v."effective_from" FROM "parameter_values" v
    WHERE v."definition_id" = d."id" AND v."facility_id" = $2::uuid AND v."effective_from" <= clock_timestamp()
    ORDER BY v."version" DESC LIMIT 1) f ON $2::uuid IS NOT NULL
  LEFT JOIN LATERAL (
    SELECT v."value", v."version", v."effective_from" FROM "parameter_values" v
    WHERE v."definition_id" = d."id" AND v."facility_id" IS NULL AND v."effective_from" <= clock_timestamp()
    ORDER BY v."version" DESC LIMIT 1) h ON true
  WHERE d."tenant_id" = $1 AND d."is_active" AND ($3::varchar IS NULL OR d."code" = $3::varchar)
  ORDER BY d."code"`

/** Vigencia de la caché de lecturas internas (`resolveInt`). */
const INTERNAL_CACHE_MS = 60_000

/**
 * Parámetros del hospital. La BD valida el valor contra la definición, la inmutabilidad, el alcance y la aprobación de un segundo
 * usuario para los sensibles; aquí se serializa por parámetro/sede (candado asesor), se audita en la misma transacción y se
 * resuelve el valor efectivo. Las lecturas de valores sensibles se auditan.
 */
@Injectable()
export class ParameterService {
  private readonly intCache = new Map<string, { value: number; expires: number }>()

  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  // ── Definiciones ─────────────────────────────────────────────────────────

  async createDefinition(dto: CreateParameterDefinitionRequestDto, actor: ParameterActor): Promise<Record<string, unknown>> {
    const name = dto.name.trim()
    if (!name) throw new BadRequestException('El nombre es obligatorio')
    try {
      const created = await this.auditService.audited(
        async manager => {
          const rows: Row[] = await manager.query(
            `INSERT INTO "parameter_definitions" ("tenant_id","code","name","description","value_type","scope","is_sensitive","default_value",
                                                  "min_value","max_value","pattern","options","created_by")
             VALUES ($1,$2,$3,$4,$5,COALESCE($6,'hospital'),COALESCE($7,false),$8::jsonb,$9,$10,$11,$12::jsonb,$13) RETURNING "id"`,
            [
              actor.tenantId,
              dto.code,
              name,
              clean(dto.description),
              dto.valueType,
              dto.scope ?? null,
              dto.isSensitive ?? null,
              jsonParam(dto.defaultValue),
              dto.minValue ?? null,
              dto.maxValue ?? null,
              clean(dto.pattern),
              jsonParam(dto.options),
              actor.userId
            ]
          )
          return String(rows[0].id)
        },
        id => ({
          action: 'CREATE',
          resourceType: 'parameter_definition',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          afterSummary: { code: dto.code, valueType: dto.valueType, scope: dto.scope ?? 'hospital', isSensitive: dto.isSensitive ?? false }
        })
      )
      this.invalidateCache(actor.tenantId)
      return this.getDefinition(created, actor)
    } catch (error) {
      if (isCode(error, '23505')) throw new ConflictException('Ya existe un parámetro con ese código en este hospital')
      if (isCode(error, '23514')) throw new BadRequestException('Los límites, el patrón o las opciones no son coherentes con el tipo del parámetro')
      throw error
    }
  }

  async updateDefinition(id: string, dto: UpdateParameterDefinitionRequestDto, actor: ParameterActor): Promise<Record<string, unknown>> {
    const sets: string[] = []
    const values: unknown[] = []
    const add = (column: string, value: unknown, cast = ''): void => {
      values.push(value)
      sets.push(`"${column}" = $${values.length}${cast}`)
    }
    if (dto.name !== undefined) {
      if (!dto.name.trim()) throw new BadRequestException('El nombre no puede quedar vacío')
      add('name', dto.name.trim())
    }
    if (dto.description !== undefined) add('description', clean(dto.description))
    if (dto.defaultValue !== undefined) add('default_value', jsonParam(dto.defaultValue), '::jsonb')
    if (dto.isActive !== undefined) add('is_active', dto.isActive)
    if (dto.isSensitive !== undefined) add('is_sensitive', dto.isSensitive)
    if (dto.minValue !== undefined) add('min_value', dto.minValue)
    if (dto.maxValue !== undefined) add('max_value', dto.maxValue)
    if (dto.pattern !== undefined) add('pattern', clean(dto.pattern))
    if (dto.options !== undefined) add('options', jsonParam(dto.options), '::jsonb')
    if (!sets.length) throw new BadRequestException('No hay cambios que aplicar')
    try {
      await this.auditService.audited(
        async manager => {
          const rows: Row[] = await manager.query('SELECT * FROM "parameter_definitions" WHERE "id" = $1 AND "tenant_id" = $2 FOR UPDATE', [
            id,
            actor.tenantId
          ])
          if (!rows.length) throw new NotFoundException('Parámetro no encontrado')
          values.push(id, actor.tenantId)
          await manager.query(
            `UPDATE "parameter_definitions" SET ${sets.join(', ')} WHERE "id" = $${values.length - 1} AND "tenant_id" = $${values.length}`,
            values
          )
          return rows[0]
        },
        before => ({
          action: 'UPDATE',
          resourceType: 'parameter_definition',
          resourceId: id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          beforeSummary: { code: before.code, isActive: before.is_active, isSensitive: before.is_sensitive },
          afterSummary: { changed: Object.keys(dto).filter(key => (dto as Record<string, unknown>)[key] !== undefined) }
        })
      )
    } catch (error) {
      if (isCode(error, '23514')) throw new BadRequestException('Los límites, el patrón o las opciones no son coherentes con el tipo del parámetro')
      throw error
    }
    this.invalidateCache(actor.tenantId)
    return this.getDefinition(id, actor)
  }

  async getDefinition(id: string, actor: ParameterActor): Promise<Record<string, unknown>> {
    const rows: Row[] = await this.dataSource.query('SELECT * FROM "parameter_definitions" WHERE "id" = $1 AND "tenant_id" = $2', [
      id,
      actor.tenantId
    ])
    if (!rows.length) throw new NotFoundException('Parámetro no encontrado')
    return mapDefinition(rows[0])
  }

  async listDefinitions(query: ParameterDefinitionQueryRequestDto, actor: ParameterActor) {
    const params: unknown[] = [actor.tenantId]
    const where = ['d."tenant_id" = $1']
    if (query.q?.trim()) {
      params.push(`%${query.q.trim().replace(/[\\%_]/g, m => `\\${m}`)}%`)
      where.push(`(d."code" ILIKE $${params.length} OR d."name" ILIKE $${params.length})`)
    }
    for (const [key, column] of [
      ['scope', 'scope'],
      ['valueType', 'value_type']
    ] as const) {
      if (query[key]) {
        params.push(query[key])
        where.push(`d."${column}" = $${params.length}`)
      }
    }
    if (query.sensitive !== undefined) {
      params.push(query.sensitive)
      where.push(`d."is_sensitive" = $${params.length}`)
    }
    if (query.active !== undefined) {
      params.push(query.active)
      where.push(`d."is_active" = $${params.length}`)
    }
    const page = query.page ?? 1
    const limit = query.limit ?? 50
    const total: Row[] = await this.dataSource.query(`SELECT count(*)::int AS n FROM "parameter_definitions" d WHERE ${where.join(' AND ')}`, params)
    const rows: Row[] = await this.dataSource.query(
      `SELECT d.* FROM "parameter_definitions" d WHERE ${where.join(' AND ')} ORDER BY d."code" LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
      params
    )
    return { items: rows.map(mapDefinition), total: Number(total[0].n), page, limit }
  }

  // ── Valores ──────────────────────────────────────────────────────────────

  /** Parámetro no sensible: se registra una nueva versión inmutable. Los sensibles pasan por solicitud de cambio. */
  async setValue(definitionId: string, dto: SetParameterValueRequestDto, actor: ParameterActor): Promise<Record<string, unknown>> {
    assertFacilityAccess(actor, dto.facilityId)
    const reason = dto.reason.trim()
    if (!reason) throw new BadRequestException('El motivo es obligatorio')
    const saved = await this.auditService
      .audited(
        async manager => {
          await manager.query(LOCK_SQL, [definitionId, dto.facilityId ?? null])
          const def = await this.definitionRow(manager, definitionId, actor)
          if (def.is_sensitive) {
            throw new ConflictException('El parámetro es sensible: proponga el cambio con una solicitud para que lo apruebe otra persona')
          }
          if (def.scope === 'hospital' && dto.facilityId)
            throw new BadRequestException('El parámetro es de alcance hospital y no admite valor por sede')
          const rows: Row[] = await manager.query(
            `INSERT INTO "parameter_values" ("tenant_id","definition_id","facility_id","version","value","effective_from","reason","changed_by")
           VALUES ($1,$2,$3,0,$4::jsonb,COALESCE($5::timestamptz, clock_timestamp()),$6,$7) RETURNING "id","version","effective_from"`,
            [actor.tenantId, definitionId, dto.facilityId ?? null, JSON.stringify(dto.value), dto.effectiveFrom ?? null, reason, actor.userId]
          )
          return { code: String(def.code), version: Number(rows[0].version), id: String(rows[0].id) }
        },
        saved => ({
          action: 'UPDATE',
          resourceType: 'parameter_value',
          resourceId: saved.id,
          actorUserId: actor.userId,
          tenantId: actor.tenantId,
          facilityId: dto.facilityId ?? undefined,
          afterSummary: { code: saved.code, version: saved.version, facilityId: dto.facilityId ?? null, reason, value: dto.value }
        })
      )
      .catch((error: unknown) => {
        if (isCode(error, '23505')) throw conflict('Otro cambio del mismo parámetro se registró al mismo tiempo; recargue e intente de nuevo')
        throw error
      })
    this.invalidateCache(actor.tenantId)
    const history = await this.dataSource.query('SELECT * FROM "parameter_values" WHERE "id" = $1 AND "tenant_id" = $2', [saved.id, actor.tenantId])
    return mapValue(history[0])
  }

  async history(definitionId: string, query: ParameterValuesQueryRequestDto, actor: ParameterActor) {
    assertFacilityAccess(actor, query.facilityId)
    const def = await this.dataSource.query('SELECT "id","code","is_sensitive" FROM "parameter_definitions" WHERE "id" = $1 AND "tenant_id" = $2', [
      definitionId,
      actor.tenantId
    ])
    if (!def.length) throw new NotFoundException('Parámetro no encontrado')
    const params: unknown[] = [definitionId, actor.tenantId]
    const where = ['v."definition_id" = $1', 'v."tenant_id" = $2']
    if (query.facilityId) {
      params.push(query.facilityId)
      where.push(`v."facility_id" = $${params.length}`)
    } else if (query.hospitalOnly) where.push('v."facility_id" IS NULL')
    const page = query.page ?? 1
    const limit = query.limit ?? 50
    const total: Row[] = await this.dataSource.query(`SELECT count(*)::int AS n FROM "parameter_values" v WHERE ${where.join(' AND ')}`, params)
    const rows: Row[] = await this.dataSource.query(
      `SELECT v.*, v."effective_from" > clock_timestamp() AS "is_scheduled" FROM "parameter_values" v WHERE ${where.join(' AND ')}
       ORDER BY v."facility_id" NULLS FIRST, v."version" DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
      params
    )
    if (def[0].is_sensitive) await this.auditSensitiveRead(actor, String(def[0].code), definitionId, 'history', rows.length)
    return { items: rows.map(mapValue), total: Number(total[0].n), page, limit }
  }

  // ── Valor efectivo ───────────────────────────────────────────────────────

  async effective(query: EffectiveParameterQueryRequestDto, actor: ParameterActor) {
    const facilityId = query.facilityId ?? actor.facilityId
    assertFacilityAccess(actor, facilityId)
    const rows: Row[] = await this.dataSource.query(EFFECTIVE_SQL, [actor.tenantId, facilityId, query.code ?? null])
    if (query.code && !rows.length) throw new NotFoundException('Parámetro no encontrado o inactivo')
    const items = rows.map(mapEffective)
    for (const item of items.filter(i => i.isSensitive)) {
      await this.auditSensitiveRead(actor, String(item.code), String(item.definitionId), 'effective', 1)
    }
    return query.code ? { ...items[0], facilityId } : { facilityId, items }
  }

  // ── Plantilla de parámetros que el sistema lee por código ──────────────

  /** Parámetros conocidos por el sistema y si el hospital ya tiene una definición con ese código exacto (activa o no). */
  async catalog(actor: ParameterActor): Promise<{ items: Record<string, unknown>[] }> {
    const codes = KNOWN_INT_PARAMETERS.map(k => k.code)
    const rows: Row[] = await this.dataSource.query(
      'SELECT "id", "code", "is_active" FROM "parameter_definitions" WHERE "tenant_id" = $1 AND "code" = ANY($2::varchar[])',
      [actor.tenantId, codes]
    )
    const byCode = new Map(rows.map(r => [String(r.code), r]))
    return {
      items: KNOWN_INT_PARAMETERS.map(k => {
        const row = byCode.get(k.code)
        return {
          code: k.code,
          area: k.area,
          name: k.name,
          description: k.description,
          valueType: 'int',
          scope: 'hospital',
          defaultValue: k.defaultValue,
          minValue: k.min,
          maxValue: k.max,
          installed: !!row,
          definitionId: row ? String(row.id) : null,
          isActive: row ? !!row.is_active : null
        }
      })
    }
  }

  /**
   * Crea, con el código exacto, el defecto, los límites y la descripción del sistema, los parámetros conocidos que el hospital
   * aún no tiene (todos o los `codes` pedidos). Nunca duplica ni modifica los existentes; cada alta se audita como cualquier
   * definición. No siembra valores: el hospital usa el defecto hasta que asigne uno.
   */
  async applyCatalog(codes: string[] | undefined, actor: ParameterActor): Promise<{ created: string[]; skipped: string[] }> {
    const wanted = codes?.length ? new Set(codes) : null
    const unknown = wanted ? [...wanted].filter(c => !KNOWN_INT_PARAMETERS.some(k => k.code === c)) : []
    if (unknown.length) throw new BadRequestException(`Parámetros desconocidos en la plantilla: ${unknown.join(', ')}`)
    const targets = KNOWN_INT_PARAMETERS.filter(k => !wanted || wanted.has(k.code))
    const existing = new Set(((await this.catalog(actor)).items.filter(i => i.installed) as { code: string }[]).map(i => i.code))
    const created: string[] = []
    const skipped: string[] = []
    for (const k of targets) {
      if (existing.has(k.code)) {
        skipped.push(k.code)
        continue
      }
      try {
        await this.createDefinition(this.templateDto(k), actor)
        created.push(k.code)
      } catch (error) {
        if (error instanceof ConflictException)
          skipped.push(k.code) // creado a la vez por otra persona
        else throw error
      }
    }
    return { created, skipped }
  }

  private templateDto(k: KnownIntParameter): CreateParameterDefinitionRequestDto {
    return {
      code: k.code,
      name: k.name,
      description: k.description,
      valueType: 'int',
      scope: 'hospital',
      isSensitive: false,
      defaultValue: k.defaultValue,
      minValue: k.min,
      maxValue: k.max
    } as CreateParameterDefinitionRequestDto
  }

  // ── Lectura interna para otros módulos ──────────────────────────────────

  /**
   * Valor entero vigente de un parámetro a nivel hospital (sin sede) para el uso interno de otros módulos. Si el hospital no
   * definió el parámetro, está inactivo, no tiene valor ni defecto, o el valor está fuera de [min, max], se usa `fallback`.
   * Caché corta por hospital/código; se invalida al registrar o aprobar un valor del hospital en este proceso.
   */
  async resolveInt(tenantId: string, code: string, fallback: number, range: { min: number; max: number }): Promise<number> {
    const key = `${tenantId}:${code}`
    const hit = this.intCache.get(key)
    if (hit && hit.expires > Date.now()) return hit.value
    const rows: Row[] = await this.dataSource.query(EFFECTIVE_SQL, [tenantId, null, code])
    const raw: unknown = rows[0] ? (rows[0].h_value ?? rows[0].default_value) : null
    const num = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN
    const value = Number.isInteger(num) && num >= range.min && num <= range.max ? num : fallback
    this.intCache.set(key, { value, expires: Date.now() + INTERNAL_CACHE_MS })
    return value
  }

  /** Olvida los valores en caché del hospital (tras un cambio de valor). */
  invalidateCache(tenantId: string): void {
    for (const key of this.intCache.keys()) if (key.startsWith(`${tenantId}:`)) this.intCache.delete(key)
  }

  // ── Auxiliares ───────────────────────────────────────────────────────────

  async definitionRow(manager: EntityManager, id: string, actor: ParameterActor): Promise<Row> {
    const rows: Row[] = await manager.query('SELECT * FROM "parameter_definitions" WHERE "id" = $1 AND "tenant_id" = $2', [id, actor.tenantId])
    if (!rows.length) throw new NotFoundException('Parámetro no encontrado')
    if (!rows[0].is_active) throw new ConflictException('El parámetro está inactivo')
    return rows[0]
  }

  private async auditSensitiveRead(actor: ParameterActor, code: string, id: string, view: string, rows: number): Promise<void> {
    await this.auditService.record({
      action: 'READ',
      resourceType: 'parameter_sensitive',
      resourceId: id,
      actorUserId: actor.userId,
      tenantId: actor.tenantId,
      afterSummary: { code, view, rows }
    })
  }
}
