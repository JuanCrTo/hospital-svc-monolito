import { BadRequestException, Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { InjectRepository } from '@nestjs/typeorm'
import { createHash, randomBytes } from 'crypto'
import { DataSource, IsNull, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { EmailService } from 'src/email/email.service'
import { RefreshToken } from 'src/iam/model/refresh-token.entity'
import { hashPassword } from 'src/utils/utils'
import { PasswordResetOrigin, PasswordResetToken } from '../model/password-reset-token.entity'
import { UserEntity } from '../model/user.entity'

/** Vigencia del enlace de restablecimiento. */
export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000

export interface PasswordResetRequest {
  userId: string
  origin: PasswordResetOrigin
  requestedBy?: string | null
  tenantId?: string | null
}

/**
 * Restablecimiento de contraseña con enlace de UN SOLO USO:
 * - nadie (tampoco un administrador) conoce ni fija la contraseña de otra persona;
 * - el token se guarda solo como hash y caduca en 30 minutos;
 * - al usarlo se cierran todas las sesiones del usuario.
 */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name)

  constructor(
    @InjectRepository(PasswordResetToken)
    private readonly tokenRepository: Repository<PasswordResetToken>,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async request(input: PasswordResetRequest): Promise<{ expiresAt: Date }> {
    const token = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS)

    const tokenId = await this.dataSource.transaction(async manager => {
      const repository = manager.getRepository(PasswordResetToken)
      // Solo el enlace más reciente es válido.
      await repository.update({ userId: input.userId, usedAt: IsNull() }, { usedAt: new Date() })
      const inserted = await repository.insert({
        userId: input.userId,
        tokenHash: this.hash(token),
        origin: input.origin,
        requestedBy: input.requestedBy ?? null,
        tenantId: input.tenantId ?? null,
        expiresAt
      })

      // Solicitud de un administrador: acto administrativo dentro del hospital → audit_logs (misma transacción).
      // Solicitud propia (sin hospital): la registra AuthService en security_events.
      if (input.origin === 'admin') {
        await this.auditService.record(
          {
            action: 'CREATE',
            resourceType: 'password_reset',
            resourceId: input.userId,
            tenantId: input.tenantId ?? null,
            actorUserId: input.requestedBy ?? null,
            afterSummary: { origin: input.origin, expiresAt: expiresAt.toISOString() }
          },
          manager
        )
      }
      return inserted.identifiers[0]?.id as string | undefined
    })

    const baseUrl = this.configService.get<string>('LOCAL_URL') ?? ''
    try {
      await this.emailService.sendEmailForgotPassword(input.userId, `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`, tokenId)
    } catch (error) {
      const reason = `Not queued: ${(error as Error).message}`
      this.logger.warn(`Password reset email not queued for user ${input.userId}: ${(error as Error).message}`)
      // Ni siquiera llegó a la cola: queda «failed» para soporte (la respuesta pública no cambia).
      if (tokenId) {
        await this.tokenRepository
          .update({ id: tokenId }, { emailStatus: 'failed', emailError: reason.slice(0, 300), emailUpdatedAt: new Date() })
          .catch(e => this.logger.warn(`Could not record password reset email status: ${(e as Error).message}`))
      }
    }
    return { expiresAt }
  }

  /** Consume el token (una sola vez), fija la contraseña elegida por el usuario y cierra sus sesiones. */
  async confirm(token: string, password: string): Promise<string> {
    const tokenHash = this.hash(token)
    const userId = await this.dataSource.transaction(async manager => {
      // Reclamo atómico: solo una petición puede consumir el token.
      const result: unknown = await manager.query(
        `UPDATE "password_reset_tokens" SET "used_at" = now()
         WHERE "token_hash" = $1 AND "used_at" IS NULL AND "expires_at" > now()
         RETURNING "user_id"`,
        [tokenHash]
      )
      // El driver pg devuelve [filas, conteo] para UPDATE ... RETURNING.
      const rows = (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as Array<{ user_id: string }>
      const row = rows[0]
      if (!row) throw new BadRequestException('Invalid or expired reset link')

      const user = await manager.getRepository(UserEntity).findOne({ where: { id: row.user_id } })
      if (!user || user.status === 'locked') throw new BadRequestException('Invalid or expired reset link')

      await manager.getRepository(UserEntity).update({ id: user.id }, { passwordHash: await hashPassword(password) })
      await manager.getRepository(RefreshToken).update({ userId: user.id, revokedAt: IsNull() }, { revokedAt: new Date() })
      return user.id
    })

    // El evento (sin hospital) se registra en security_events desde AuthService.
    return userId
  }

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex')
  }
}
