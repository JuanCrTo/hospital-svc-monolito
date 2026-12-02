import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { getLogContext } from '../log-context.storage'
import { THROTTLE_WINDOW_MINUTES } from './security-event.constants'
import { SecurityEvent, SecurityEventOutcome, SecurityEventType } from './security-event.entity'

export interface SecurityEventRecord {
  eventType: SecurityEventType
  outcome: SecurityEventOutcome
  userId?: string | null
  email?: string | null
  tenantId?: string | null
  ip?: string | null
  userAgent?: string | null
  details?: Record<string, unknown> | null
}

export interface ThrottleRule {
  eventType: SecurityEventType
  outcomes: SecurityEventOutcome[]
  email?: string | null
  ip?: string | null
  maxPerEmail?: number
  maxPerIp?: number
}

@Injectable()
export class SecurityEventService {
  private readonly logger = new Logger(SecurityEventService.name)

  constructor(
    @InjectRepository(SecurityEvent)
    private readonly repository: Repository<SecurityEvent>
  ) {}

  /** Registra el evento. Un fallo aquí no debe tumbar el login, pero sí quedar visible en los logs. */
  async record(entry: SecurityEventRecord): Promise<void> {
    const context = getLogContext()
    try {
      await this.repository.insert({
        eventType: entry.eventType,
        outcome: entry.outcome,
        userId: entry.userId ?? null,
        email: SecurityEventService.normalizeEmail(entry.email),
        tenantId: entry.tenantId ?? null,
        ip: entry.ip ?? context?.ip ?? null,
        userAgent: entry.userAgent?.slice(0, 300) ?? null,
        requestId: context?.requestId ?? null,
        details: entry.details ?? null
      })
    } catch (error) {
      this.logger.error(`SECURITY EVENT NOT RECORDED (${entry.eventType}/${entry.outcome}): ${(error as Error).message}`)
    }
  }

  /** ¿Se superó el umbral en la ventana? (por correo y/o por IP). */
  async isThrottled(rule: ThrottleRule): Promise<boolean> {
    const email = SecurityEventService.normalizeEmail(rule.email)
    const ip = rule.ip ?? getLogContext()?.ip ?? null
    const checks: Array<Promise<boolean>> = []
    if (email && rule.maxPerEmail) checks.push(this.countSince(rule, 'email', email).then(count => count >= rule.maxPerEmail!))
    if (ip && rule.maxPerIp) checks.push(this.countSince(rule, 'ip', ip).then(count => count >= rule.maxPerIp!))
    return (await Promise.all(checks)).some(Boolean)
  }

  tooManyRequests(): HttpException {
    return new HttpException(`Too many attempts. Try again in ${THROTTLE_WINDOW_MINUTES} minutes.`, HttpStatus.TOO_MANY_REQUESTS)
  }

  private async countSince(rule: ThrottleRule, column: 'email' | 'ip', value: string): Promise<number> {
    const rows: Array<{ count: number }> = await this.repository.query(
      `SELECT count(*)::int AS "count" FROM "security_events"
       WHERE "${column}" = $1 AND "event_type" = $2 AND "outcome" = ANY($3)
         AND "occurred_at" > now() - make_interval(mins => $4)`,
      [value, rule.eventType, rule.outcomes, THROTTLE_WINDOW_MINUTES]
    )
    return rows[0]?.count ?? 0
  }

  static normalizeEmail(email?: string | null): string | null {
    const value = email?.trim().toLowerCase()
    return value ? value.slice(0, 320) : null
  }
}
