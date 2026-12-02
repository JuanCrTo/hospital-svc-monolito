/**
 * Verificación y restauración de un respaldo de archivos. No toca la base ni el origen.
 *
 *   npm run storage:restore-check -- --out /ruta/respaldo
 *       → compara cada archivo con el manifiesto (faltantes, corruptos, sobrantes). Si hay archivos cifrados exige
 *         BACKUP_ENCRYPTION_KEY y los descifra en flujo para comprobar la etiqueta GCM y el SHA-256 del original.
 *         Código 2 si algo falla.
 *
 *   npm run storage:restore-check -- --out /ruta/respaldo --decrypt-to /ruta/claro
 *       → además escribe los archivos en claro (misma estructura, sin `.enc`), verificados; nunca sobrescribe.
 *
 *   npm run storage:restore-check -- --out /ruta/respaldo --migrate-local /ruta/destino [--execute]
 *       → sube cada archivo al proveedor `LocalFileStorageService` con el MISMO public_id (la base no cambia),
 *         descifrando si hace falta. Sin `--execute` es una simulación. Para otro proveedor, implementar
 *         `MigrationTarget` siguiendo docs/respaldo-archivos.md.
 */
import 'reflect-metadata'
import { LocalFileStorageService } from 'src/common/storage/local-file-storage.service'
import { decryptBackupTo, loadEncryptionKey, migrateFromBackup, verifyBackup } from './lib/storage-backup-core'

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  const value = (flag: string): string | undefined => {
    const i = argv.indexOf(flag)
    return i >= 0 ? argv[i + 1] : undefined
  }
  const out = value('--out')
  if (!out) throw new Error('Falta --out <directorio del respaldo>')
  const key = loadEncryptionKey(process.env)

  const v = await verifyBackup(out, { key })
  console.log(
    `Manifiesto: ${v.total} · íntegros: ${v.ok} (cifrados: ${v.encrypted}) · faltantes: ${v.missing.length} · corruptos: ${v.corrupted.length} · sin manifiesto: ${v.extra.length}`
  )
  for (const p of [...v.missing.map(p => `faltante ${p}`), ...v.corrupted.map(p => `corrupto ${p}`), ...v.extra.map(p => `sobrante ${p}`)].slice(
    0,
    50
  )) {
    console.log(`  - ${p}`)
  }
  const broken = v.missing.length > 0 || v.corrupted.length > 0
  if (broken) process.exitCode = 2

  const decryptTo = value('--decrypt-to')
  if (decryptTo) {
    if (broken) throw new Error('El respaldo no está íntegro: no se restaura')
    const d = await decryptBackupTo(out, decryptTo, key)
    console.log(`\nRestaurados en claro: ${d.written}/${d.total} · fallidos: ${d.failed.length}`)
    for (const f of d.failed.slice(0, 50)) console.log(`  - ${f}`)
    if (d.failed.length) process.exitCode = 2
  }

  const target = value('--migrate-local')
  if (target) {
    if (broken) throw new Error('El respaldo no está íntegro: no se migra')
    const execute = argv.includes('--execute')
    const m = await migrateFromBackup(out, new LocalFileStorageService(target), { dryRun: !execute, key })
    console.log(
      `\n${execute ? '' : '[SIMULACIÓN] '}Migración: ${m.total} · ${execute ? 'subidos' : 'por subir'}: ${m.uploaded} · ya existían: ${m.skipped} · fallidos: ${m.failed.length}`
    )
    for (const f of m.failed.slice(0, 50)) console.log(`  - ${f}`)
    if (m.failed.length) process.exitCode = 2
  }
}

main().catch(error => {
  console.error(`Error: ${error?.message ?? error}`)
  process.exit(1)
})
