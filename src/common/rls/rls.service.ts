import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { getLogContext } from '../logging/log-context.storage'

interface PgClient {
  query(sql: string, values: unknown[]): Promise<unknown>
}

type ObtainConnection = () => Promise<[PgClient, (error?: unknown) => void]>

interface PostgresDriverLike {
  obtainMasterConnection?: ObtainConnection
  obtainSlaveConnection?: ObtainConnection
}

const SET_CONTEXT_SQL = `
  SELECT set_config('app.tenant_id', $1, false),
         set_config('app.facility_id', $2, false),
         set_config('app.user_id', $3, false),
         set_config('app.is_platform', $4, false)
`

/**
 * Fija el contexto RLS (hospital, sede, usuario, plataforma) en cada conexión que TypeORM toma del pool.
 *
 * IMPORTANTE: no se usa el evento `acquire` del pool. Cuando el pool está lleno, la conexión se entrega a una petición
 * en espera DENTRO del contexto asíncrono de la petición que la libera, así que `acquire` leía el contexto equivocado
 * y una petición podía consultar con el hospital/usuario/elevación de otra. Aquí el contexto se lee después del `await`,
 * que siempre continúa en el contexto de quien pidió la conexión, y el `set_config` se completa antes de devolverla.
 */
@Injectable()
export class RlsService implements OnModuleInit {
  private readonly logger = new Logger(RlsService.name)

  constructor(private readonly dataSource: DataSource) {}

  onModuleInit(): void {
    const driver = this.dataSource.driver as unknown as PostgresDriverLike
    for (const method of ['obtainMasterConnection', 'obtainSlaveConnection'] as const) {
      const original = driver[method]
      if (typeof original !== 'function') continue
      const bound = original.bind(driver)
      driver[method] = async () => {
        const connection = await bound()
        const [client, release] = connection
        try {
          await client.query(SET_CONTEXT_SQL, RlsService.contextValues())
        } catch (error) {
          // Sin contexto aplicado la conexión no debe usarse: se devuelve al pool con error (se descarta).
          release(error)
          this.logger.error(`RLS context not applied: ${(error as Error).message}`)
          throw error
        }
        return connection
      }
    }
  }

  static contextValues(): string[] {
    const context = getLogContext()
    return [context?.tenantId ?? '', context?.facilityId ?? '', context?.actorUserId ?? '', context?.isPlatformAdmin ? 'true' : 'false']
  }
}
