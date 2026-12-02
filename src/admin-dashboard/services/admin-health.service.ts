import { Injectable } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { RabbitMQService } from 'src/rabbitmq/rabbitmq.service'
import { HOSPITAL_SCOPE_REQUIRED } from '../constants/admin-dashboard.constants'
import { DashboardScope, Json } from '../interfaces/admin-dashboard.interface'
import { int } from '../utils/number.util'

/** Salud de la plataforma: base de datos, migraciones aplicadas contra las declaradas en el código y RabbitMQ. */
@Injectable()
export class AdminHealthService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly rabbit: RabbitMQService
  ) {}

  async health(s: DashboardScope): Promise<Json> {
    if (!s.hospitalWide) return { available: false, reason: HOSPITAL_SCOPE_REQUIRED }
    let database: Json
    const started = Date.now()
    try {
      await this.dataSource.query('SELECT 1')
      database = { status: 'up', latencyMs: Date.now() - started }
    } catch {
      database = { status: 'down', latencyMs: null }
    }

    let migrations: Json
    try {
      // La API no puede leer la tabla `migrations` (privilegios mínimos): una función SECURITY DEFINER devuelve solo el resumen.
      const [r] = await this.dataSource.query(`SELECT * FROM admin_dashboard_migration_status()`)
      const declared = this.dataSource.migrations.length
      const applied = int(r.applied)
      migrations = {
        status: applied >= declared ? 'up_to_date' : 'pending',
        applied,
        declared,
        pending: Math.max(0, declared - applied),
        latest: r.latest_name ?? null
      }
    } catch {
      migrations = { status: 'unknown', applied: null, declared: this.dataSource.migrations.length, pending: null, latest: null }
    }

    let broker: Json
    try {
      const conn = this.rabbit.connection as unknown as { connection?: { stream?: { destroyed?: boolean } } }
      broker = { status: conn?.connection?.stream?.destroyed ? 'down' : 'up' }
    } catch {
      broker = { status: 'down' }
    }
    const ok = database.status === 'up' && migrations.status !== 'pending' && broker.status === 'up'
    return {
      available: true,
      status: database.status === 'down' ? 'down' : ok ? 'ok' : 'degraded',
      database,
      migrations,
      rabbitmq: broker,
      process: { uptimeSeconds: Math.round(process.uptime()), node: process.version },
      checkedAt: new Date()
    }
  }
}
