import { Injectable, UnauthorizedException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { createHash, randomBytes, randomUUID } from 'crypto'
import { EntityManager, IsNull, Repository } from 'typeorm'
import { UserEntity } from '../user/model/user.entity'
import { RefreshToken } from './model/refresh-token.entity'
import { SecurityEventService } from '../common/logging/security/security-event.service'

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000

export interface RefreshTokenMeta {
  ip: string | null
  userAgent: string | null
}

export interface RotatedRefreshToken {
  userId: string
  tenantId: string | null
  facilityId: string | null
  refreshToken: string
  isPlatformAdmin: boolean
}

@Injectable()
export class RefreshTokenService {
  constructor(
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepository: Repository<RefreshToken>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly securityEvents: SecurityEventService
  ) {}

  async issue(
    userId: string,
    tenantId: string | null,
    facilityId: string | null,
    meta: RefreshTokenMeta,
    familyId: string = randomUUID(),
    manager?: EntityManager
  ): Promise<{ token: string; familyId: string; id: string }> {
    const token = randomBytes(48).toString('base64url')
    const repository = manager ? manager.getRepository(RefreshToken) : this.refreshTokenRepository
    const inserted = await repository.insert({
      userId,
      tenantId,
      facilityId,
      tokenHash: this.hash(token),
      familyId,
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      ip: meta.ip,
      userAgent: meta.userAgent
    })
    return { token, familyId, id: inserted.identifiers[0]?.id as string }
  }

  async rotate(rawToken: string, meta: RefreshTokenMeta): Promise<RotatedRefreshToken> {
    const current = await this.refreshTokenRepository.findOne({ where: { tokenHash: this.hash(rawToken) } })

    if (!current || current.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Invalid refresh token')
    }

    // Reclamo atómico + emisión del sucesor en UNA transacción: una petición concurrente con el mismo
    // token espera el bloqueo de fila, ve el reclamo ya confirmado y revoca la familia COMPLETA,
    // incluido el token recién emitido (si no, el ganador podría emitirlo después de la revocación).
    const outcome = await this.refreshTokenRepository.manager.transaction(async manager => {
      const claimed = await manager
        .createQueryBuilder()
        .update(RefreshToken)
        .set({ revokedAt: () => 'now()' })
        .where('id = :id AND revoked_at IS NULL', { id: current.id })
        .execute()
      if (claimed.affected !== 1) return { kind: 'reused' as const }

      const user = await manager.getRepository(UserEntity).findOne({ where: { id: current.userId } })
      if (!user || user.status !== 'active') return { kind: 'inactive' as const }

      const next = await this.issue(user.id, current.tenantId, current.facilityId, meta, current.familyId, manager)
      await manager.update(RefreshToken, { id: current.id }, { replacedByTokenId: next.id ?? null })
      return { kind: 'rotated' as const, user, next }
    })

    if (outcome.kind === 'reused') {
      // Posible robo de sesión: alguien presentó un refresh token ya rotado.
      await this.revokeFamily(current.familyId)
      await this.securityEvents.record({
        eventType: 'refresh_reuse',
        outcome: 'blocked',
        userId: current.userId,
        tenantId: current.tenantId,
        ip: meta.ip,
        userAgent: meta.userAgent,
        details: { familyId: current.familyId, familyRevoked: true }
      })
      throw new UnauthorizedException('Refresh token already used')
    }
    if (outcome.kind === 'inactive') {
      await this.revokeFamily(current.familyId)
      throw new UnauthorizedException('Invalid refresh token')
    }
    const { user, next } = outcome

    return {
      userId: user.id,
      tenantId: current.tenantId,
      facilityId: current.facilityId,
      refreshToken: next.token,
      isPlatformAdmin: user.isPlatformAdmin === true
    }
  }

  /** Revoca la familia del token y devuelve el usuario (null si el token no existe). */
  async revoke(rawToken: string): Promise<string | null> {
    const current = await this.refreshTokenRepository.findOne({ where: { tokenHash: this.hash(rawToken) } })
    if (!current) return null
    await this.revokeFamily(current.familyId)
    return current.userId
  }

  async revokeForUserTenant(userId: string, tenantId: string | null, manager?: EntityManager): Promise<void> {
    const repository = manager ? manager.withRepository(this.refreshTokenRepository) : this.refreshTokenRepository
    await repository.update({ userId, tenantId: tenantId ?? IsNull(), revokedAt: IsNull() }, { revokedAt: new Date() })
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.refreshTokenRepository.update({ familyId, revokedAt: IsNull() }, { revokedAt: new Date() })
  }

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex')
  }
}
