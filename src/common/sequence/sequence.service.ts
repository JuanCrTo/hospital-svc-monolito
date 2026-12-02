import { Injectable } from '@nestjs/common'
import { EntityManager } from 'typeorm'
import { NextSequenceResult, SequenceFormat, SequenceScope } from './interfaces/sequence.interface'

const NEXT_VALUE_SQL = `
  INSERT INTO "tenant_sequences" ("tenant_id", "scope", "period", "last_value")
  VALUES ($1, $2, $3, 1)
  ON CONFLICT ("tenant_id", "scope", "period")
  DO UPDATE SET "last_value" = "tenant_sequences"."last_value" + 1, "updated_at" = now()
  RETURNING "last_value"
`

@Injectable()
export class SequenceService {
  /**
   * Obtiene el siguiente consecutivo de forma atómica (UPSERT con bloqueo de fila).
   * Debe ejecutarse dentro de la misma transacción que persiste el documento.
   */
  /**
   * @param timeZone zona horaria de la sede: el año del consecutivo es el año LOCAL (una factura emitida el 31 de
   *                 diciembre a las 20:00 en Bogotá es del año que termina, no del siguiente como daría UTC).
   */
  async next(
    manager: EntityManager,
    tenantId: string,
    scope: SequenceScope,
    format: SequenceFormat,
    now = new Date(),
    timeZone = 'UTC'
  ): Promise<NextSequenceResult> {
    const period = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric' }).format(now)
    const rows: Array<{ last_value: number | string }> = await manager.query(NEXT_VALUE_SQL, [tenantId, scope, period])
    const value = Number(rows[0].last_value)
    const formatted = `${format.prefix}-${period}-${String(value).padStart(format.padding ?? 6, '0')}`
    return { value, period, formatted }
  }
}
