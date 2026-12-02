jest.mock('mailgun.js', () => ({ __esModule: true, default: jest.fn().mockImplementation(() => ({ client: () => ({ messages: { create: jest.fn() } }) })) }))

import { EmailConsumer } from './email.consumer'

const TOKEN_ID = '11111111-2222-4333-8444-555555555555'
const QUEUE = 'forgot_password_email_queue'

/** Consumidor con RabbitMQ, BD y Mailgun simulados; captura los UPDATE a `password_reset_tokens`. */
const build = (send: jest.Mock, currentStatus: string | null = 'pending') => {
  const handlers: Record<string, (msg: unknown) => Promise<void>> = {}
  const queries: { sql: string; params: unknown[] }[] = []
  const rabbit = {
    channel: { ack: jest.fn() },
    assertRetryDelay: jest.fn(),
    publishRetry: jest.fn(),
    publishDeadLetter: jest.fn(),
    consume: jest.fn(async (q: string, cb: (msg: unknown) => Promise<void>) => void (handlers[q] = cb))
  }
  const manager = { query: jest.fn(async () => []) }
  const dataSource = {
    manager,
    transaction: jest.fn(async (fn: (m: unknown) => unknown) => fn(manager)),
    query: jest.fn(async (sql: string, params: unknown[]) => {
      queries.push({ sql, params })
      return sql.startsWith('SELECT') ? [{ email_status: currentStatus }] : []
    })
  }
  const consumer = new EmailConsumer(rabbit as never, { findOne: jest.fn(), update: jest.fn() } as never, dataSource as never)
  ;(consumer as unknown as { client: unknown }).client = { messages: { create: send } }
  const deliver = async (payload: unknown, headers: Record<string, unknown> = {}) => {
    await handlers[QUEUE]({ content: Buffer.from(JSON.stringify(payload)), properties: { headers } })
    await new Promise(r => setImmediate(r))
  }
  const updates = () => queries.filter(q => q.sql.includes('UPDATE "password_reset_tokens"'))
  return { consumer, rabbit, deliver, updates }
}

const message = { type: 'forgot-password', to: 'ana@t.test', subject: 'Reset', resetLink: 'https://h/reset?token=x', resetTokenId: TOKEN_ID }

describe('EmailConsumer: estado del correo de restablecimiento', () => {
  const env = { ...process.env }
  beforeAll(() => Object.assign(process.env, { MAILGUN_API_KEY: 'k', MAILGUN_DOMAIN: 'mg.test', EMAIL_DELIVERY: '', EMAIL_MAX_ATTEMPTS: '3' }))
  afterAll(() => (process.env = env))

  it('enviado → sent con el Message-Id y sin el enlace', async () => {
    const t = build(jest.fn().mockResolvedValue({ id: '<abc@mg>' }))
    await t.consumer.onModuleInit()
    await t.deliver(message)
    const [u] = t.updates()
    expect(u.params).toEqual([TOKEN_ID, 'sent', null, 'abc@mg'])
    expect(JSON.stringify(u.params)).not.toContain('token=x')
    expect(t.rabbit.channel.ack).toHaveBeenCalled()
  })

  it('error permanente → failed con motivo y a la cola de muertos', async () => {
    const t = build(jest.fn().mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 400, details: 'Sandbox domain' })))
    await t.consumer.onModuleInit()
    await t.deliver(message)
    expect(t.rabbit.publishDeadLetter).toHaveBeenCalled()
    expect(t.updates()[0].params.slice(0, 3)).toEqual([TOKEN_ID, 'failed', 'Sandbox domain'])
  })

  it('error transitorio con intentos restantes → reintento, sin cambiar el estado', async () => {
    const t = build(jest.fn().mockRejectedValue(Object.assign(new Error('Service Unavailable'), { status: 503 })))
    await t.consumer.onModuleInit()
    await t.deliver(message)
    expect(t.rabbit.publishRetry).toHaveBeenCalled()
    expect(t.updates()).toHaveLength(0)
  })

  it('ya enviado → no se reenvía', async () => {
    const send = jest.fn()
    const t = build(send, 'sent')
    await t.consumer.onModuleInit()
    await t.deliver(message)
    expect(send).not.toHaveBeenCalled()
    expect(t.updates()).toHaveLength(0)
  })

  it('mensaje incompleto con token → failed (no se queda pending)', async () => {
    const t = build(jest.fn())
    await t.consumer.onModuleInit()
    await t.deliver({ ...message, resetLink: undefined })
    expect(t.updates()[0].params.slice(0, 2)).toEqual([TOKEN_ID, 'failed'])
  })

  it('mensaje viejo sin token o id inválido → no consulta ni escribe', async () => {
    const t = build(jest.fn().mockResolvedValue({ id: '<a@mg>' }))
    await t.consumer.onModuleInit()
    await t.deliver({ ...message, resetTokenId: undefined })
    await t.deliver({ ...message, resetTokenId: "x' OR 1=1" })
    expect(t.updates()).toHaveLength(0)
  })
})
