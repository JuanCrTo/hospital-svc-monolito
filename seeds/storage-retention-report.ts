/**
 * Informe de retención de archivos clínicos (SOLO LECTURA: no borra nada).
 *
 *   npm run storage:retention-report               → resumen por hospital
 *   npm run storage:retention-report -- --cloudinary → además compara con Cloudinary y lista archivos huérfanos
 *
 * Regla de conservación usada (Colombia, Res. 1995/1999 modificada por Res. 839/2017 — confirmar con el área jurídica):
 * la historia clínica y sus soportes se conservan al menos RETENTION_YEARS (15) años desde la última atención del paciente.
 * Un archivo "vencido" solo es candidato a revisión: la aplicación nunca lo borra sola.
 */
import 'reflect-metadata'
import 'dotenv/config'
import { DataSource } from 'typeorm'
import { buildTypeOrmOptions } from 'src/typeorm-config/typeorm.config'
import { logContextStorage } from 'src/common/logging/log-context.storage'
import { RlsService } from 'src/common/rls/rls.service'
import { FileKind, FileState, findOrphans, knownPublicIds, retentionGroups, retentionYearsFrom } from 'src/storage-monitor/retention-queries'

const RETENTION_YEARS = retentionYearsFrom(process.env.CLINICAL_RETENTION_YEARS)

const KIND_LABEL: Record<FileKind, string> = { patient_document: 'documento del paciente', order_attachment: 'adjunto de orden' }
const STATE_LABEL: Record<FileState, string> = { active: 'vigente', voided: 'anulado', cancelled_order: 'de orden cancelada' }

const asPlatform = <T>(work: () => Promise<T>): Promise<T> => logContextStorage.run({ tenantId: '', isPlatformAdmin: true } as never, work)

const mb = (bytes: string | number): string => `${(Number(bytes) / 1048576).toFixed(2)} MB`

async function cloudinaryOrphans(known: Set<string>): Promise<string[]> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const cloudinary = require('cloudinary').v2
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true
  })
  const ids: string[] = []
  for (const resourceType of ['image', 'raw', 'video']) {
    let cursor: string | undefined
    do {
      const page = await cloudinary.api.resources({
        type: 'private',
        resource_type: resourceType,
        prefix: 'hospital/',
        max_results: 500,
        next_cursor: cursor
      })
      for (const r of page.resources as { public_id: string }[]) ids.push(r.public_id)
      cursor = page.next_cursor
    } while (cursor)
  }
  return findOrphans(ids, known)
}

async function main(): Promise<void> {
  const withCloudinary = process.argv.includes('--cloudinary')
  const ds = new DataSource({ ...buildTypeOrmOptions(key => process.env[key]), extra: { max: 2 } } as never)
  await ds.initialize()
  new RlsService(ds).onModuleInit()
  try {
    const query = (sql: string, params?: unknown[]) => ds.query(sql, params)
    const rows = await asPlatform(() => retentionGroups(query, RETENTION_YEARS))
    console.log(`Retención: ${RETENTION_YEARS} años desde la última atención del paciente. Este informe no borra nada.\n`)
    if (!rows.length) console.log('No hay archivos clínicos registrados.')
    for (const r of rows) {
      console.log(
        `${r.tenantName} · ${KIND_LABEL[r.kind]} · ${STATE_LABEL[r.state]}: ${r.files} archivo(s), ${mb(r.bytes)}; conservar al menos hasta ${r.oldestRetainUntil ?? '—'}; vencidos (para revisión): ${r.expired}`
      )
    }
    const total = rows.reduce((acc, r) => acc + Number(r.bytes), 0)
    console.log(`\nTotal: ${rows.reduce((acc, r) => acc + r.files, 0)} archivo(s), ${mb(total)}.`)

    if (withCloudinary) {
      const known = await asPlatform(() => knownPublicIds(query))
      const orphans = await cloudinaryOrphans(known)
      console.log(`\nCloudinary: ${orphans.length} archivo(s) sin registro en la base (huérfanos).`)
      // Solo se muestra la carpeta del hospital, no el nombre completo (contiene ids de pacientes).
      for (const id of orphans.slice(0, 50)) console.log(`  - ${id.split('/').slice(0, 2).join('/')}/…`)
      if (orphans.length) console.log('Revisarlos antes de borrar: pueden ser subidas que fallaron a mitad de camino.')
    }
  } finally {
    await ds.destroy()
  }
}

main().catch(error => {
  console.error(`Error: ${error?.message ?? error}`)
  process.exit(1)
})
