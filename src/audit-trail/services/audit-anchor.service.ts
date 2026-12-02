import { appendFile } from 'fs/promises'
import { Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Cron, CronExpression } from '@nestjs/schedule'
import axios from 'axios'
import { DataSource } from 'typeorm'
import { AuditAnchorResponseDto, AuditAnchorRunResponseDto, AuditAnchorVerifyResponseDto } from '../dto/response/audit-anchor-response.dto'

interface ChainHead {
  table_name: string
  chain_key: string
  chain_seq: string
  row_hash: string
}

const PUBLISH_TIMEOUT_MS = 5000

/**
 * Ancla la cabeza de cada cadena de hashes FUERA de la base de datos (archivo y/o webhook) y en `audit_anchors`.
 * Quien tenga acceso de superusuario a la base puede reescribir la cadena completa, pero no el hash ya publicado:
 * la verificación contra las anclas detecta registros recientes borrados o alterados. El hueco que queda es el
 * intervalo entre dos anclas (por defecto 1 hora; AUDIT_ANCHOR_CRON lo cambia).
 *
 * Destinos (variables de entorno, ambos opcionales):
 * - AUDIT_ANCHOR_FILE: archivo donde se agrega una línea JSON por anclaje (idealmente en un volumen de solo-anexar/WORM).
 * - AUDIT_ANCHOR_WEBHOOK_URL (+ AUDIT_ANCHOR_WEBHOOK_TOKEN): recibe el mismo JSON por POST. Solo viaja número de
 *   secuencia, hash y fecha; nunca contenido clínico ni datos personales.
 */
@Injectable()
export class AuditAnchorService {
  private readonly logger = new Logger(AuditAnchorService.name)
  private running = false

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService
  ) {}

  @Cron(process.env.AUDIT_ANCHOR_CRON || CronExpression.EVERY_HOUR, { name: 'audit-anchor' })
  async scheduled(): Promise<void> {
    if (this.configService.get<string>('AUDIT_ANCHOR_ENABLED') === 'false') return
    try {
      const verification = await this.verify()
      if (!verification.valid) {
        this.logger.error(
          `AUDIT CHAIN TAMPERING DETECTED: ${verification.problems.length} anchor(s) no longer match`,
          JSON.stringify(verification.problems.slice(0, 20))
        )
      }
      await this.anchorNow()
    } catch (error) {
      this.logger.error(`Audit anchoring failed: ${(error as Error).message}`)
    }
  }

  /** Publica y registra las cabezas que cambiaron desde el último anclaje. */
  async anchorNow(): Promise<AuditAnchorRunResponseDto> {
    if (this.running) return { anchored: 0, published: [], skipped: true }
    this.running = true
    try {
      const heads: ChainHead[] = await this.dataSource.query('SELECT * FROM audit_chain_heads()')
      const fresh: ChainHead[] = []
      for (const head of heads) {
        const known: unknown[] = await this.dataSource.query(
          'SELECT 1 FROM audit_anchors WHERE table_name = $1 AND chain_key = $2 AND chain_seq = $3',
          [head.table_name, head.chain_key, head.chain_seq]
        )
        if (known.length === 0) fresh.push(head)
      }
      if (fresh.length === 0) return { anchored: 0, published: [], skipped: false }

      const anchoredAt = new Date().toISOString()
      const payload = JSON.stringify({
        anchoredAt,
        heads: fresh.map(head => ({ table: head.table_name, chain: head.chain_key, seq: Number(head.chain_seq), hash: head.row_hash }))
      })
      const published = await this.publish(payload)

      // Se guarda aunque no haya destino externo (queda al menos el respaldo en la base); `published_to` dice dónde salió.
      const label = published.length ? published.join(',').slice(0, 200) : null
      await this.dataSource.query(
        `INSERT INTO audit_anchors (table_name, chain_key, chain_seq, row_hash, anchored_at, published_to)
         SELECT t, k, s::bigint, h, $5::timestamptz, $6
         FROM unnest($1::text[], $2::text[], $3::text[], $4::text[]) AS x(t, k, s, h)
         ON CONFLICT DO NOTHING`,
        [fresh.map(h => h.table_name), fresh.map(h => h.chain_key), fresh.map(h => h.chain_seq), fresh.map(h => h.row_hash), anchoredAt, label]
      )
      if (published.length === 0) {
        this.logger.warn(
          'Audit anchors saved only in the database: configure AUDIT_ANCHOR_FILE or AUDIT_ANCHOR_WEBHOOK_URL to publish them externally'
        )
      }
      return { anchored: fresh.length, published, skipped: false }
    } finally {
      this.running = false
    }
  }

  async verify(): Promise<AuditAnchorVerifyResponseDto> {
    const [{ count }]: Array<{ count: string }> = await this.dataSource.query('SELECT count(*) AS count FROM audit_anchors')
    const rows: Array<{ anchor_id: string; table_name: string; chain_key: string; chain_seq: string; anchored_at: Date; problem: string }> =
      await this.dataSource.query('SELECT * FROM audit_anchors_verify()')
    return {
      valid: rows.length === 0,
      anchorsChecked: Number(count),
      problems: rows.map(row => ({
        anchorId: row.anchor_id,
        table: row.table_name,
        chain: row.chain_key,
        seq: Number(row.chain_seq),
        anchoredAt: row.anchored_at,
        problem: row.problem as 'missing' | 'hash_mismatch'
      })),
      checkedAt: new Date()
    }
  }

  async list(limit = 100): Promise<AuditAnchorResponseDto[]> {
    const rows: Array<{
      id: string
      table_name: string
      chain_key: string
      chain_seq: string
      row_hash: string
      anchored_at: Date
      published_to: string | null
    }> = await this.dataSource.query('SELECT * FROM audit_anchors ORDER BY anchored_at DESC, chain_seq DESC LIMIT $1', [Math.min(limit, 500)])
    return rows.map(row => ({
      id: row.id,
      table: row.table_name,
      chain: row.chain_key,
      seq: Number(row.chain_seq),
      hash: row.row_hash,
      anchoredAt: row.anchored_at,
      publishedTo: row.published_to
    }))
  }

  private async publish(payload: string): Promise<string[]> {
    const published: string[] = []
    const file = this.configService.get<string>('AUDIT_ANCHOR_FILE')?.trim()
    if (file) {
      try {
        await appendFile(file, `${payload}\n`, { encoding: 'utf8', mode: 0o640 })
        published.push('file')
      } catch (error) {
        this.logger.error(`Anchor not written to AUDIT_ANCHOR_FILE: ${(error as Error).message}`)
      }
    }
    const url = this.configService.get<string>('AUDIT_ANCHOR_WEBHOOK_URL')?.trim()
    if (url) {
      const token = this.configService.get<string>('AUDIT_ANCHOR_WEBHOOK_TOKEN')?.trim()
      try {
        await axios.post(url, payload, {
          timeout: PUBLISH_TIMEOUT_MS,
          headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }
        })
        published.push('webhook')
      } catch (error) {
        this.logger.error(`Anchor not delivered to AUDIT_ANCHOR_WEBHOOK_URL: ${(error as Error).message}`)
      }
    }
    return published
  }
}
