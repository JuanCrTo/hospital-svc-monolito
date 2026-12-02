import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { getLogContext } from '../log-context.storage'
import { AuditAction, AuditLog } from './audit-log.entity'

export interface AuditRecord {
  action: AuditAction
  resourceType: string
  resourceId?: string | null
  actorUserId?: string | null
  tenantId?: string | null
  facilityId?: string | null
  ip?: string | null
  requestId?: string | null
  beforeSummary?: Record<string, unknown> | null
  afterSummary?: Record<string, unknown> | null
}

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepository: Repository<AuditLog>,
    private readonly dataSource: DataSource
  ) {}

  /**
   * Ejecuta un cambio y su auditoría en UNA transacción: si falla la escritura del registro,
   * el cambio se revierte (no hay cambios sin rastro). `entry` recibe el resultado de `work`.
   * Si `manager` ya es una transacción abierta, se reutiliza en lugar de abrir otra.
   */
  async audited<T>(
    work: (manager: EntityManager) => Promise<T>,
    entry: (result: T) => AuditRecord | AuditRecord[] | null,
    manager?: EntityManager
  ): Promise<T> {
    const run = async (transaction: EntityManager): Promise<T> => {
      const result = await work(transaction)
      const entries = entry(result)
      for (const item of Array.isArray(entries) ? entries : entries ? [entries] : []) {
        await this.record(item, transaction)
      }
      return result
    }
    return manager?.queryRunner?.isTransactionActive ? run(manager) : this.dataSource.transaction(run)
  }

  /**
   * Registra un evento de auditoría. Si se pasa `manager`, el registro forma parte de la misma
   * transacción que el cambio auditado: o se guardan ambos o ninguno.
   */
  async record(entry: AuditRecord, manager?: EntityManager): Promise<void> {
    const context = getLogContext()
    const repository = manager ? manager.getRepository(AuditLog) : this.auditLogRepository

    await repository.insert({
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId ?? null,
      actorUserId: entry.actorUserId ?? context?.actorUserId ?? null,
      tenantId: entry.tenantId ?? context?.tenantId ?? null,
      facilityId: entry.facilityId ?? context?.facilityId ?? null,
      ip: entry.ip ?? context?.ip ?? null,
      requestId: entry.requestId ?? context?.requestId ?? null,
      beforeSummary: entry.beforeSummary ?? null,
      afterSummary: entry.afterSummary ?? null
    })
  }
}
