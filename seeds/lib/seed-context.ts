import { Client, types } from 'pg'
import { v5 as uuidv5 } from 'uuid'

// Fechas (DATE) como texto 'YYYY-MM-DD' para no desplazar el día por zona horaria.
types.setTypeParser(1082, value => value)

/** Espacio de nombres fijo: los mismos datos producen siempre los mismos UUID (idempotencia). */
const SEED_NAMESPACE = '6f1d3c2a-9b7e-4f0a-8c51-2d4e6a8b0c13'

export type Row = Record<string, any>

export interface RlsSession {
  tenantId?: string | null
  userId?: string | null
  facilityId?: string | null
  isPlatform?: boolean
}

/**
 * Envoltorio sobre una conexión `pg` que aplica el mismo contexto RLS que la API
 * (`set_config(..., true)` local a la transacción) y ofrece inserciones idempotentes.
 */
export class SeedContext {
  readonly created: Record<string, number> = {}
  readonly existing: Record<string, number> = {}

  constructor(readonly db: Client) {}

  /** UUID determinista a partir de una clave legible. */
  uid(key: string): string {
    return uuidv5(key, SEED_NAMESPACE)
  }

  async query<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    const result = await this.db.query(sql, params.map(normalize))
    return result.rows as T[]
  }

  /** Mismo SQL que `applyRlsContext` (src/common/rls/rls-context.helper.ts). */
  async setRls(session: RlsSession): Promise<void> {
    await this.db.query(
      `SELECT set_config('app.tenant_id', $1, true),
              set_config('app.user_id', $2, true),
              set_config('app.facility_id', $3, true),
              set_config('app.is_platform', $4, true)`,
      [session.tenantId ?? '', session.userId ?? '', session.facilityId ?? '', session.isPlatform ? 'true' : 'false']
    )
  }

  async transaction<T>(session: RlsSession, work: () => Promise<T>): Promise<T> {
    await this.db.query('BEGIN')
    try {
      await this.setRls(session)
      const result = await work()
      await this.db.query('COMMIT')
      return result
    } catch (error) {
      await this.db.query('ROLLBACK')
      throw error
    }
  }

  /**
   * Inserta la fila solo si no existe una que coincida con `key` (PK o clave natural).
   * Se consulta antes de insertar para no disparar triggers BEFORE INSERT en re-ejecuciones
   * (p. ej. encuentros ya cerrados). `build` solo se evalúa al crear, así los consecutivos
   * no se consumen dos veces.
   */
  async ensure(table: string, key: Row, build: () => Row | Promise<Row> = () => ({})): Promise<{ row: Row; created: boolean }> {
    const keyColumns = Object.keys(key)
    const params: unknown[] = []
    const where = keyColumns
      .map(column => {
        if (key[column] === null || key[column] === undefined) return `"${column}" IS NULL`
        params.push(key[column])
        return `"${column}" = $${params.length}`
      })
      .join(' AND ')
    const found = await this.query(`SELECT * FROM "${table}" WHERE ${where} LIMIT 1`, params)
    if (found[0]) {
      this.existing[table] = (this.existing[table] ?? 0) + 1
      return { row: found[0], created: false }
    }
    const data = { ...key, ...(await build()) }
    const columns = Object.keys(data).filter(column => data[column] !== undefined)
    const sql =
      `INSERT INTO "${table}" (${columns.map(column => `"${column}"`).join(', ')}) ` +
      `VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')}) RETURNING *`
    // Objetos y arreglos de columnas (jsonb) viajan como JSON.
    const inserted = await this.query(sql, columns.map(column => toJsonColumn(data[column])))
    this.created[table] = (this.created[table] ?? 0) + 1
    return { row: inserted[0] ?? data, created: true }
  }

  /** Atajo para filas con UUID determinista como clave. */
  async ensureById(table: string, key: string, build: () => Row | Promise<Row>): Promise<{ row: Row; created: boolean }> {
    return this.ensure(table, { id: this.uid(`${table}:${key}`) }, build)
  }

  /** UPSERT atómico idéntico al de SequenceService y demás servicios con consecutivo. */
  async nextSequence(tenantId: string, scope: string, period: string): Promise<number> {
    const rows = await this.query<{ last_value: number }>(
      `INSERT INTO "tenant_sequences" ("tenant_id", "scope", "period", "last_value")
       VALUES ($1, $2, $3, 1)
       ON CONFLICT ("tenant_id", "scope", "period")
       DO UPDATE SET "last_value" = "tenant_sequences"."last_value" + 1, "updated_at" = now()
       RETURNING "last_value"`,
      [tenantId, scope, period]
    )
    return Number(rows[0].last_value)
  }
}

/** Parámetros de consulta: los arreglos se envían como arreglos de PostgreSQL (p. ej. `ANY($1::uuid[])`). */
function normalize(value: unknown): unknown {
  if (value === undefined) return null
  if (value === null || value instanceof Date || Buffer.isBuffer(value) || Array.isArray(value)) return value
  if (typeof value === 'object') return JSON.stringify(value)
  return value
}

function toJsonColumn(value: unknown): unknown {
  return Array.isArray(value) ? JSON.stringify(value) : value
}
