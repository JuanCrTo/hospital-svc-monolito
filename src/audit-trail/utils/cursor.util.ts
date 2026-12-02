import { BadRequestException } from '@nestjs/common'
import { AuditCursor } from '../interfaces/audit-trail.interface'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Cursor opaco base64url de "timestamp|id" (timestamp con microsegundos). */
export const encodeCursor = (cursor: AuditCursor): string => Buffer.from(`${cursor.ts}|${cursor.id}`, 'utf8').toString('base64url')

export const decodeCursor = (raw: string): AuditCursor => {
  const [ts, id] = Buffer.from(raw, 'base64url').toString('utf8').split('|')
  if (!ts || !id || !UUID.test(id) || Number.isNaN(Date.parse(ts))) throw new BadRequestException('Cursor inválido')
  return { ts, id }
}
