import { createHmac } from 'crypto'
import {
  classifyEmailError,
  emailHash,
  findSuppression,
  normalizeMessageId,
  PermanentEmailError,
  retryDelayMs,
  verifyMailgunSignature
} from './email-delivery'

const apiError = (status: number, message: string, details = '') => Object.assign(new Error(message), { status, details, type: 'MailgunAPIError' })

describe('classifyEmailError', () => {
  it.each([
    [apiError(503, 'Service Unavailable'), true],
    [apiError(500, 'Internal'), true],
    [apiError(429, 'Too Many Requests'), true],
    [apiError(408, 'Timeout'), true],
    // mailgun.js convierte la red caída en 400 con el código de Node como mensaje
    [apiError(400, 'ECONNREFUSED', 'connect ECONNREFUSED 127.0.0.1:1'), true],
    [apiError(400, 'ECONNABORTED'), true],
    [Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }), true],
    [new Error('algo raro sin status'), true],
    [apiError(400, 'Sandbox subdomains are for test purposes only'), false],
    [apiError(401, 'Forbidden'), false],
    [apiError(403, 'Domain not allowed'), false],
    [apiError(404, 'template not found'), false],
    [new PermanentEmailError('Faltan campos'), false]
  ])('%#', (error, transient) => {
    expect(classifyEmailError(error).transient).toBe(transient)
  })

  it('el motivo no pasa de 300 caracteres', () => {
    expect(classifyEmailError(apiError(400, 'x'.repeat(500))).reason.length).toBeLessThanOrEqual(300)
  })
})

describe('retryDelayMs', () => {
  it('crece exponencialmente con tope', () => {
    expect([1, 2, 3, 4].map(a => retryDelayMs(a, 1000, 5000))).toEqual([1000, 2000, 4000, 5000])
  })
})

describe('verifyMailgunSignature', () => {
  const key = 'clave-de-firma'
  const sign = (timestamp: string, token: string) =>
    createHmac('sha256', key)
      .update(timestamp + token)
      .digest('hex')
  const now = 1_800_000_000

  it('acepta una firma válida y reciente', () => {
    expect(verifyMailgunSignature(key, { timestamp: String(now), token: 'tok', signature: sign(String(now), 'tok') }, now)).toBe('ok')
  })
  it('rechaza firma alterada, clave distinta o campos ausentes', () => {
    const ts = String(now)
    expect(verifyMailgunSignature(key, { timestamp: ts, token: 'tok', signature: sign(ts, 'otro') }, now)).toBe('invalid')
    expect(verifyMailgunSignature('otra', { timestamp: ts, token: 'tok', signature: sign(ts, 'tok') }, now)).toBe('invalid')
    expect(verifyMailgunSignature(key, { timestamp: ts, token: 'tok' }, now)).toBe('invalid')
    expect(verifyMailgunSignature(key, undefined, now)).toBe('invalid')
    expect(verifyMailgunSignature('', { timestamp: ts, token: 'tok', signature: sign(ts, 'tok') }, now)).toBe('invalid')
  })
  it('rechaza repeticiones de más de 15 minutos (y relojes adelantados)', () => {
    const old = String(now - 16 * 60)
    expect(verifyMailgunSignature(key, { timestamp: old, token: 'tok', signature: sign(old, 'tok') }, now)).toBe('stale')
    const future = String(now + 16 * 60)
    expect(verifyMailgunSignature(key, { timestamp: future, token: 'tok', signature: sign(future, 'tok') }, now)).toBe('stale')
  })
})

describe('supresión', () => {
  it('la huella ignora mayúsculas y espacios y no contiene la dirección', () => {
    expect(emailHash(' Ana@Correo.com ')).toBe(emailHash('ana@correo.com'))
    expect(emailHash('ana@correo.com')).toMatch(/^[0-9a-f]{64}$/)
  })
  it('rebote y queja bloquean todo; la baja solo los avisos al paciente', async () => {
    const managerWith = (reason: string | null) => ({ query: jest.fn().mockResolvedValue(reason ? [{ reason }] : []) }) as never
    expect(await findSuppression(managerWith('bounce'), 'a@b.c', false)).toBe('bounce')
    expect(await findSuppression(managerWith('complaint'), 'a@b.c', true)).toBe('complaint')
    expect(await findSuppression(managerWith('unsubscribe'), 'a@b.c', true)).toBe('unsubscribe')
    expect(await findSuppression(managerWith('unsubscribe'), 'a@b.c', false)).toBeNull()
    expect(await findSuppression(managerWith(null), 'a@b.c', true)).toBeNull()
  })
})

describe('normalizeMessageId', () => {
  it('quita <> y rechaza valores no texto', () => {
    expect(normalizeMessageId('<20261122.abc@mg.test>')).toBe('20261122.abc@mg.test')
    expect(normalizeMessageId('20261122.abc@mg.test')).toBe('20261122.abc@mg.test')
    expect(normalizeMessageId(undefined)).toBeNull()
  })
})
