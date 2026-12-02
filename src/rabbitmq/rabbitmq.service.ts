import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common'
import * as amqp from 'amqplib'
import { Channel, Connection } from 'amqplib'

@Injectable()
export class RabbitMQService implements OnModuleInit, OnModuleDestroy {
  private conn: Connection | null = null
  private ch: Channel | null = null

  // Nombres de las colas
  public static readonly QUEUES = {
    FORGOT_PASSWORD: 'forgot_password_email_queue',
    WELCOME: 'welcome_email_queue',
    INVITATION: 'invitation_email_queue',
    NEW_RESULT: 'new_result_email_queue',
    APPOINTMENT_REMINDER: 'appointment_reminder_email_queue',
    APPOINTMENT_CONFIRMATION: 'appointment_confirmation_email_queue'
  } as const

  /**
   * Intercambio de reintentos de correo: cada cola de espera se enlaza por la cabecera `retry-delay-ms` (sin prefijo `x-`:
   * el intercambio `headers` ignora esas cabeceras al enrutar).
   */
  public static readonly EMAIL_RETRY_EXCHANGE = 'email.retry'

  /** Cola de muertos de una cola de correo: mensajes con error permanente o sin más intentos (se revisan a mano). */
  public static dlqOf(queue: string): string {
    return `${queue}.dlq`
  }

  public get channel(): Channel {
    if (!this.ch) {
      throw new Error('RabbitMQ channel not initialized')
    }
    return this.ch
  }

  public get connection(): Connection {
    if (!this.conn) {
      throw new Error('RabbitMQ connection not established')
    }
    return this.conn
  }

  async onModuleInit() {
    try {
      this.conn = await amqp.connect(process.env.RABBITMQ_URL)
      this.ch = await this.conn.createChannel()

      // Configuración de ambas colas
      await this.ch.assertQueue(RabbitMQService.QUEUES.FORGOT_PASSWORD, { durable: true })
      await this.ch.assertQueue(RabbitMQService.QUEUES.WELCOME, { durable: true })
      await this.ch.assertQueue(RabbitMQService.QUEUES.INVITATION, { durable: true })
      await this.ch.assertQueue(RabbitMQService.QUEUES.NEW_RESULT, { durable: true })
      await this.ch.assertQueue(RabbitMQService.QUEUES.APPOINTMENT_REMINDER, { durable: true })
      await this.ch.assertQueue(RabbitMQService.QUEUES.APPOINTMENT_CONFIRMATION, { durable: true })
      // Colas de muertos (una por cola de correo) e intercambio de reintentos (solo funciones estándar de RabbitMQ).
      for (const queue of Object.values(RabbitMQService.QUEUES)) {
        await this.ch.assertQueue(RabbitMQService.dlqOf(queue), { durable: true })
      }
      await this.ch.assertExchange(RabbitMQService.EMAIL_RETRY_EXCHANGE, 'headers', { durable: true })

      console.log('RabbitMQ connected and channels created for both email types')
    } catch (error) {
      console.warn('RabbitMQ no disponible; funciones de correo en modo degradado:', error?.message ?? error)
    }
  }

  async onModuleDestroy() {
    try {
      if (this.ch) {
        await this.ch.close()
        this.ch = null
      }
      if (this.conn) {
        await this.conn.close()
        this.conn = null
      }
      console.log('RabbitMQ connection closed')
    } catch (error) {
      console.error('Error closing RabbitMQ connection:', error)
    }
  }

  async publish(queue: string, message: any) {
    if (!this.ch) {
      throw new Error('Channel not available')
    }

    console.log(`Publishing to queue ${queue}`)

    this.ch.sendToQueue(queue, Buffer.from(JSON.stringify(message)), {
      persistent: true
    })
  }

  /**
   * Cola de espera para reintentos de `delayMs`: sin consumidores, cada mensaje caduca a los `delayMs` y RabbitMQ lo
   * devuelve (dead-letter al intercambio por defecto) a la cola de la que vino, porque se publica con esa clave de ruta.
   * Una cola por espera evita que un mensaje con espera larga bloquee a los de espera corta.
   */
  async assertRetryDelay(delayMs: number): Promise<void> {
    const ch = this.channel
    const queue = `${RabbitMQService.EMAIL_RETRY_EXCHANGE}.${delayMs}ms`
    await ch.assertQueue(queue, { durable: true, arguments: { 'x-message-ttl': delayMs, 'x-dead-letter-exchange': '' } })
    await ch.bindQueue(queue, RabbitMQService.EMAIL_RETRY_EXCHANGE, '', { 'x-match': 'all', 'retry-delay-ms': String(delayMs) })
  }

  /** Reprograma un mensaje de `queue` para dentro de `delayMs` (la cola de espera debe existir: `assertRetryDelay`). */
  publishRetry(queue: string, content: Buffer, delayMs: number, headers: Record<string, unknown>): void {
    this.channel.publish(RabbitMQService.EMAIL_RETRY_EXCHANGE, queue, content, {
      persistent: true,
      headers: { ...headers, 'retry-delay-ms': String(delayMs) }
    })
  }

  /** Manda el mensaje a la cola de muertos de `queue` con el motivo en las cabeceras. */
  publishDeadLetter(queue: string, content: Buffer, headers: Record<string, unknown>): void {
    this.channel.sendToQueue(RabbitMQService.dlqOf(queue), content, { persistent: true, headers })
  }

  async consume(queue: string, callback: (msg: amqp.ConsumeMessage | null) => void) {
    if (!this.ch) {
      throw new Error('Channel not available')
    }
    await this.ch.consume(queue, callback, { noAck: false })
  }
}
