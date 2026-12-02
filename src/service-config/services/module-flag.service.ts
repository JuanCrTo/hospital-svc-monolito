import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { rowsOf } from 'src/shift/utils/shift.util'
import { DEFAULT_PAGE_SIZE, PLATFORM_MODULES, PlatformModule } from '../constants/service-config.constants'
import { EffectiveModulesQueryRequestDto, ModuleHistoryQueryRequestDto, SetModuleFlagRequestDto } from '../dto/request/service-config-request.dto'
import { EffectiveModule, ModuleFlagView, ServiceConfigActor } from '../interfaces/service-config.interface'
import { mapFlag } from '../mapper/service-config.mapper'
import { ModuleFlagHistory } from '../model/module-flag-history.entity'
import { ModuleFlag } from '../model/module-flag.entity'

const NIL_UUID = '00000000-0000-0000-0000-000000000000'

/**
 * Banderas de módulos de la plataforma por hospital y por sede.
 * Regla de resolución (la usarán otros módulos/guards vía `effective`): sin fila el módulo está ACTIVO; una bandera del hospital en
 * `false` apaga el módulo en todas las sedes y no se puede reactivar desde una sede; la bandera de la sede decide cuando el hospital no lo apaga.
 */
@Injectable()
export class ModuleFlagService {
  constructor(
    @InjectRepository(ModuleFlag) private readonly repository: Repository<ModuleFlag>,
    @InjectRepository(ModuleFlagHistory) private readonly historyRepository: Repository<ModuleFlagHistory>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService
  ) {}

  async list(actor: ServiceConfigActor): Promise<ModuleFlagView[]> {
    const rows = await this.repository
      .createQueryBuilder('f')
      .where('f.tenant_id = :tenantId AND (f.facility_id IS NULL OR f.facility_id = :fid)', { tenantId: actor.tenantId, fid: actor.facilityId })
      .orderBy('f.module', 'ASC')
      .addOrderBy('f.facility_id', 'ASC', 'NULLS FIRST')
      .getMany()
    return rows.map(mapFlag)
  }

  /** Estado efectivo de cada módulo (o de uno) para una sede del hospital. */
  async effective(query: EffectiveModulesQueryRequestDto, actor: ServiceConfigActor): Promise<EffectiveModule[]> {
    const facilityId = query.facilityId ?? actor.facilityId
    if (facilityId !== actor.facilityId) await this.assertFacilityAccess(facilityId, actor)
    const flags = await this.repository
      .createQueryBuilder('f')
      .where('f.tenant_id = :tenantId AND (f.facility_id IS NULL OR f.facility_id = :fid)', { tenantId: actor.tenantId, fid: facilityId })
      .getMany()
    const modules = query.module ? [query.module] : [...PLATFORM_MODULES]
    return modules.map(module => this.resolve(module, flags))
  }

  /** Activa o desactiva un módulo en el hospital o en la sede activa. UPSERT condicional: repetir el mismo estado es un 409. */
  async set(module: PlatformModule, dto: SetModuleFlagRequestDto, actor: ServiceConfigActor): Promise<ModuleFlagView> {
    const reason = dto.reason?.trim() || null
    if (!dto.enabled && !reason) throw new BadRequestException('Desactivar un módulo exige un motivo')
    const facilityId = dto.scope === 'facility' ? actor.facilityId : null
    const flag = await this.auditService.audited(
      async manager => {
        if (facilityId && dto.enabled) {
          const [hospital] = await manager.query(
            'SELECT "enabled" FROM "module_flags" WHERE "tenant_id" = $1 AND "facility_id" IS NULL AND "module" = $2',
            [actor.tenantId, module]
          )
          if (hospital && hospital.enabled === false) {
            throw new ConflictException('El módulo está desactivado para todo el hospital; actívalo primero a ese nivel')
          }
        }
        const rows = rowsOf<{ id: string }>(
          await manager.query(
            `INSERT INTO "module_flags" ("tenant_id", "facility_id", "module", "enabled", "reason", "changed_by")
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT ("tenant_id", coalesce("facility_id", '${NIL_UUID}'::uuid), "module")
             DO UPDATE SET "enabled" = EXCLUDED."enabled", "reason" = EXCLUDED."reason", "changed_by" = EXCLUDED."changed_by"
             WHERE "module_flags"."enabled" <> EXCLUDED."enabled"
             RETURNING "id"`,
            [actor.tenantId, facilityId, module, dto.enabled, reason, actor.userId]
          )
        )
        if (rows.length !== 1) throw new ConflictException(`El módulo ya está ${dto.enabled ? 'activado' : 'desactivado'} en ese alcance`)
        return manager.getRepository(ModuleFlag).findOneOrFail({ where: { id: rows[0].id, tenantId: actor.tenantId } })
      },
      row => ({
        action: 'STATE_CHANGE',
        resourceType: 'module_flag',
        resourceId: row.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { module, enabled: !dto.enabled },
        afterSummary: { module, scope: dto.scope, enabled: dto.enabled, reason }
      })
    )
    return mapFlag(flag)
  }

  async history(query: ModuleHistoryQueryRequestDto, actor: ServiceConfigActor): Promise<ModuleFlagHistory[]> {
    const builder = this.historyRepository
      .createQueryBuilder('h')
      .where('h.tenant_id = :tenantId AND (h.facility_id IS NULL OR h.facility_id = :fid)', { tenantId: actor.tenantId, fid: actor.facilityId })
    if (query.module) builder.andWhere('h.module = :module', { module: query.module })
    return builder
      .orderBy('h.changed_at', 'DESC')
      .take(query.limit ?? DEFAULT_PAGE_SIZE)
      .getMany()
  }

  private resolve(module: PlatformModule, flags: ModuleFlag[]): EffectiveModule {
    const hospital = flags.find(f => f.module === module && f.facilityId === null)
    const facility = flags.find(f => f.module === module && f.facilityId !== null)
    if (hospital && !hospital.enabled) return this.view(module, false, 'hospital', hospital)
    if (facility) return this.view(module, facility.enabled, 'facility', facility)
    if (hospital) return this.view(module, hospital.enabled, 'hospital', hospital)
    return { module, enabled: true, source: 'default', reason: null, changedAt: null }
  }

  private view(module: PlatformModule, enabled: boolean, source: 'hospital' | 'facility', flag: ModuleFlag): EffectiveModule {
    return { module, enabled, source, reason: flag.reason, changedAt: flag.updatedAt }
  }

  /** La sede debe ser del hospital y el actor debe tener acceso activo a ella. */
  private async assertFacilityAccess(facilityId: string, actor: ServiceConfigActor): Promise<void> {
    const [row] = await this.dataSource.query(
      `SELECT f."id" FROM "facilities" f
       JOIN "facility_assignments" fa ON fa."facility_id" = f."id" AND fa."status" = 'active'
       JOIN "memberships" m ON m."id" = fa."membership_id" AND m."user_id" = $3 AND m."tenant_id" = $1 AND m."status" = 'active'
       WHERE f."id" = $2 AND f."tenant_id" = $1`,
      [actor.tenantId, facilityId, actor.userId]
    )
    if (!row) throw new NotFoundException('La sede no existe o no tienes acceso a ella')
  }
}
