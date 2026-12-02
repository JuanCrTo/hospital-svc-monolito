import { createHmac } from 'crypto'
import { MailgunWebhookService } from './mailgun-webhook.service'

const KEY = 'clave-webhook'
const signed = (event: Record<string, unknown>, token = `t-${Math.random()}`, ts = Math.floor(Date.now() / 1000)) => ({
  signature: {
    timestamp: String(ts),
    token,
    signature: createHmac('sha256', KEY)
      .update(ts + token)
      .digest('hex')
  },
  'event-data': event
})

describe('MailgunWebhookService', () => {
  let queries: { sql: string; params: unknown[] }[]
  let service: MailgunWebhookService
  beforeEach(() => {
    process.env.MAILGUN_WEBHOOK_SIGNING_KEY = KEY
    queries = []
    const manager = { query: jest.fn(async (sql: string, params: unknown[]) => (queries.push({ sql, params }), [])) }
    const dataSource = { manager, transaction: jest.fn(async (fn: (m: unknown) => unknown) => fn(manager)) }
    service = new MailgunWebhookService(dataSource as never)
  })
  afterAll(() => delete process.env.MAILGUN_WEBHOOK_SIGNING_KEY)

  it('rebote permanente: suprime la dirección (solo su huella) y marca el envío por Message-Id', async () => {
    const res = await service.handle(
      signed({ event: 'failed', severity: 'permanent', recipient: 'ana@correo.com', message: { headers: { 'message-id': 'abc@mg' } } })
    )
    expect(res).toEqual({ event: 'failed', handled: true })
    const insert = queries.find(q => q.sql.includes('email_suppressions'))
    expect(insert?.params[1]).toBe('bounce')
    expect(JSON.stringify(insert?.params)).not.toContain('ana@correo.com')
    expect(queries.filter(q => q.sql.includes('UPDATE') && q.params[0] === 'abc@mg')).toHaveLength(3)
    expect(queries.some(q => q.sql.includes('password_reset_tokens') && q.params[0] === 'abc@mg')).toBe(true)
  })

  it('fallo temporal: no suprime', async () => {
    await service.handle(signed({ event: 'failed', severity: 'temporary', recipient: 'ana@correo.com' }))
    expect(queries).toHaveLength(0)
  })

  it('queja: suprime como complaint', async () => {
    await service.handle(signed({ event: 'complained', recipient: 'ana@correo.com' }))
    expect(queries[0].params[1]).toBe('complaint')
  })

  it('rechaza firma inválida, vieja o token repetido', async () => {
    const bad = signed({ event: 'delivered' })
    bad.signature.signature = '0'.repeat(64)
    await expect(service.handle(bad)).rejects.toMatchObject({ status: 401 })
    await expect(service.handle(signed({ event: 'delivered' }, 'tok', Math.floor(Date.now() / 1000) - 3600))).rejects.toMatchObject({ status: 401 })
    const once = signed({ event: 'delivered' }, 'unico')
    await expect(service.handle(once)).resolves.toEqual({ event: 'delivered', handled: false })
    await expect(service.handle(once)).rejects.toMatchObject({ status: 401 })
  })

  it('sin clave configurada → 503', async () => {
    delete process.env.MAILGUN_WEBHOOK_SIGNING_KEY
    await expect(service.handle(signed({ event: 'delivered' }))).rejects.toMatchObject({ status: 503 })
  })
})
