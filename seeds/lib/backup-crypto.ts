/**
 * Cifrado de los archivos del respaldo: AES-256-GCM, nonce aleatorio de 12 bytes por archivo, etiqueta de 16 bytes.
 * Formato en disco:  "HISBK1\0\0" (8) | nonce (12) | texto cifrado | etiqueta (16)
 * Datos autenticados adicionales (AAD): la ruta relativa del archivo en el respaldo, para que no se pueda cambiar un
 * archivo cifrado por otro sin que falle la etiqueta.
 * La clave viene de BACKUP_ENCRYPTION_KEY (base64 de 32 bytes). Nunca se imprime ni se escribe.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto'
import { promises as fs } from 'fs'
import { Transform } from 'stream'

export const MAGIC = Buffer.from('HISBK1\0\0', 'latin1')
const NONCE = 12
const TAG = 16
const ALGO = 'aes-256-gcm'

/** Lee la clave del entorno. `required`: error claro si falta. Nunca incluye el valor en los mensajes. */
export function loadEncryptionKey(env: NodeJS.ProcessEnv = process.env, required = false): Buffer | undefined {
  const raw = env.BACKUP_ENCRYPTION_KEY?.trim()
  if (!raw) {
    if (required) throw new Error('Falta BACKUP_ENCRYPTION_KEY (clave AES-256 en base64, 32 bytes). Generar con: openssl rand -base64 32')
    return undefined
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) throw new Error('BACKUP_ENCRYPTION_KEY no es base64 válido')
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) throw new Error(`BACKUP_ENCRYPTION_KEY debe decodificar a 32 bytes (decodifica a ${key.length})`)
  return key
}

/** Transform: texto en claro → MAGIC | nonce | cifrado | etiqueta. */
export function createEncryptStream(key: Buffer, aad: string): Transform {
  const nonce = randomBytes(NONCE)
  const cipher = createCipheriv(ALGO, key, nonce)
  cipher.setAAD(Buffer.from(aad, 'utf8'))
  let headerSent = false
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      const out = cipher.update(chunk)
      if (!headerSent) {
        headerSent = true
        return cb(null, Buffer.concat([MAGIC, nonce, out]))
      }
      cb(null, out)
    },
    flush(cb) {
      const final = cipher.final()
      cb(null, Buffer.concat([headerSent ? Buffer.alloc(0) : Buffer.concat([MAGIC, nonce]), final, cipher.getAuthTag()]))
    }
  })
}

export interface EncryptedHeader {
  nonce: Buffer
  tag: Buffer
  bodyStart: number
  /** Posición (exclusiva) del final del texto cifrado. */
  bodyEnd: number
}

export async function readEncryptedHeader(path: string): Promise<EncryptedHeader> {
  const fh = await fs.open(path, 'r')
  try {
    const { size } = await fh.stat()
    if (size < MAGIC.length + NONCE + TAG) throw new Error('archivo cifrado truncado')
    const head = Buffer.alloc(MAGIC.length + NONCE)
    await fh.read(head, 0, head.length, 0)
    if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('no es un archivo cifrado del respaldo')
    const tag = Buffer.alloc(TAG)
    await fh.read(tag, 0, TAG, size - TAG)
    return { nonce: head.subarray(MAGIC.length), tag, bodyStart: head.length, bodyEnd: size - TAG }
  } finally {
    await fh.close()
  }
}

/** Transform: texto cifrado (sin cabecera ni etiqueta) → claro. Falla al final si la etiqueta no valida. */
export function createDecryptStream(key: Buffer, header: EncryptedHeader, aad: string): Transform {
  const decipher = createDecipheriv(ALGO, key, header.nonce)
  decipher.setAAD(Buffer.from(aad, 'utf8'))
  decipher.setAuthTag(header.tag)
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      cb(null, decipher.update(chunk))
    },
    flush(cb) {
      try {
        cb(null, decipher.final())
      } catch {
        cb(new Error('etiqueta GCM inválida (clave equivocada o archivo alterado)'))
      }
    }
  })
}
