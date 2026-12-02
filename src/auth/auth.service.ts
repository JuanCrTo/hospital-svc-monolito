import { Injectable, UnauthorizedException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { JwtService } from '@nestjs/jwt'
import { EmailService } from 'src/email/email.service'
import { comparePassword, hashPassword } from 'src/utils/utils'
import { SecurityEventService } from 'src/common/logging/security/security-event.service'
import {
  PASSWORD_RESET_MAX_FAILED_CONFIRMS_PER_IP,
  PASSWORD_RESET_MAX_REQUESTS_PER_EMAIL,
  PASSWORD_RESET_MAX_REQUESTS_PER_IP,
  SIGN_IN_MAX_FAILURES_PER_EMAIL,
  SIGN_IN_MAX_FAILURES_PER_IP
} from 'src/common/logging/security/security-event.constants'
import { getLogContext } from 'src/common/logging/log-context.storage'
import { UserService } from '../user/user.service'
import { SignInResponseDto } from './dto/response/signIn-auth-response.dto'
import { IJwtPayload } from './interfaces/jwt-payload.interface'
import { IamService } from 'src/iam/iam.service'
import { RefreshTokenMeta, RefreshTokenService } from 'src/iam/refresh-token.service'
import { SelectContextRequestDto } from './dto/request/select-context-auth-request.dto'
import { SelectContextResponseDto } from './dto/response/select-context-auth-response.dto'
import { PasswordResetService } from 'src/user/password-reset/password-reset.service'

const ACCESS_EXPIRES_IN_SECONDS = 900

/** Hash señuelo: el login tarda lo mismo exista o no la cuenta (evita enumerar correos por tiempo). */
let dummyPasswordHash: Promise<string> | null = null
const getDummyHash = () => (dummyPasswordHash ??= hashPassword('dummy-password-for-timing'))

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly emailService: EmailService,
    private readonly iamService: IamService,
    private readonly refreshTokenService: RefreshTokenService,
    private readonly passwordResetService: PasswordResetService,
    private readonly securityEvents: SecurityEventService
  ) {}

  async signIn(email: string, password: string, meta: RefreshTokenMeta): Promise<SignInResponseDto> {
    const base = { eventType: 'sign_in' as const, email, ip: meta.ip, userAgent: meta.userAgent }
    const throttled = await this.securityEvents.isThrottled({
      eventType: 'sign_in',
      outcomes: ['failure'],
      email,
      ip: meta.ip,
      maxPerEmail: SIGN_IN_MAX_FAILURES_PER_EMAIL,
      maxPerIp: SIGN_IN_MAX_FAILURES_PER_IP
    })
    if (throttled) {
      await this.securityEvents.record({ ...base, outcome: 'blocked' })
      throw this.securityEvents.tooManyRequests()
    }

    const user = await this.userService.findByEmailRaw(email)
    const isPasswordValid = await comparePassword(password, user?.passwordHash ?? (await getDummyHash()))
    if (!user || !isPasswordValid || user.status !== 'active') {
      const reason = !user ? 'unknown_account' : !isPasswordValid ? 'bad_password' : `status_${user.status}`
      await this.securityEvents.record({ ...base, outcome: 'failure', userId: user?.id ?? null, details: { reason } })
      throw new UnauthorizedException()
    }

    const logContext = getLogContext()
    if (logContext) logContext.actorUserId = user.id

    const contexts = await this.iamService.listAvailableContexts(user.id)
    const context = contexts.length === 1 ? contexts[0] : null

    const accessToken = await this.signAccessToken({
      userId: user.id,
      tenantId: context?.tenantId ?? null,
      facilityId: context?.facilityId ?? null,
      permissionsVersion: context?.permissionsVersion ?? null,
      isPlatformAdmin: user.isPlatformAdmin === true
    })
    const refresh = await this.refreshTokenService.issue(user.id, context?.tenantId ?? null, context?.facilityId ?? null, meta)
    await this.securityEvents.record({ ...base, outcome: 'success', userId: user.id, tenantId: context?.tenantId ?? null })

    return {
      access_token: accessToken,
      refresh_token: refresh.token,
      token_type: 'Bearer',
      expires_in: ACCESS_EXPIRES_IN_SECONDS,
      context,
      contexts
    }
  }

  async refresh(rawToken: string, meta: RefreshTokenMeta): Promise<SignInResponseDto> {
    let rotated: Awaited<ReturnType<RefreshTokenService['rotate']>>
    try {
      rotated = await this.refreshTokenService.rotate(rawToken, meta)
    } catch (error) {
      await this.securityEvents.record({
        eventType: 'refresh',
        outcome: 'failure',
        ip: meta.ip,
        userAgent: meta.userAgent,
        details: { reason: (error as Error).message }
      })
      throw error
    }

    let permissionsVersion: number | null = null
    let names: { tenantName: string; facilityName: string | null } | null = null
    if (rotated.tenantId) {
      const context = await this.iamService.getContext(rotated.userId, rotated.tenantId, rotated.facilityId).catch(() => null)
      if (!context) throw new UnauthorizedException('Membership is no longer active')
      permissionsVersion = context.permissionsVersion
      names = await this.iamService.contextNames(rotated.userId, rotated.tenantId, rotated.facilityId)
    }
    const contexts = await this.iamService.listAvailableContexts(rotated.userId)

    const accessToken = await this.signAccessToken({
      userId: rotated.userId,
      tenantId: rotated.tenantId,
      facilityId: rotated.facilityId,
      permissionsVersion,
      isPlatformAdmin: rotated.isPlatformAdmin
    })

    return {
      access_token: accessToken,
      refresh_token: rotated.refreshToken,
      token_type: 'Bearer',
      expires_in: ACCESS_EXPIRES_IN_SECONDS,
      context: rotated.tenantId
        ? {
            tenantId: rotated.tenantId,
            tenantName: names?.tenantName,
            facilityId: rotated.facilityId,
            facilityName: names?.facilityName ?? null,
            permissionsVersion: permissionsVersion ?? 0
          }
        : null,
      contexts
    }
  }

  async logout(rawToken: string): Promise<void> {
    const userId = await this.refreshTokenService.revoke(rawToken)
    await this.securityEvents.record({ eventType: 'logout', outcome: userId ? 'success' : 'failure', userId })
  }

  async acceptInvitation(rawToken: string, password: string): Promise<void> {
    try {
      await this.iamService.acceptInvitation(rawToken, password)
    } catch (error) {
      await this.securityEvents.record({ eventType: 'invitation_accept', outcome: 'failure', details: { reason: (error as Error).message } })
      throw error
    }
    const logContext = getLogContext()
    await this.securityEvents.record({
      eventType: 'invitation_accept',
      outcome: 'success',
      userId: logContext?.actorUserId ?? null,
      tenantId: logContext?.tenantId ?? null
    })
  }

  async selectContext(userId: string, dto: SelectContextRequestDto): Promise<SelectContextResponseDto> {
    const user = await this.userService.findByIdRaw(userId)
    if (!user || user.status !== 'active') throw new UnauthorizedException()

    const context = await this.iamService.getContext(userId, dto.tenantId, dto.facilityId ?? null).catch(async error => {
      await this.securityEvents.record({
        eventType: 'context_switch',
        outcome: 'failure',
        userId,
        tenantId: dto.tenantId,
        details: { facilityId: dto.facilityId ?? null, reason: (error as Error).message }
      })
      throw error
    })
    await this.securityEvents.record({
      eventType: 'context_switch',
      outcome: 'success',
      userId,
      tenantId: dto.tenantId,
      details: { facilityId: dto.facilityId ?? null }
    })

    const names = await this.iamService.contextNames(userId, dto.tenantId, dto.facilityId ?? null)
    const accessToken = await this.signAccessToken({
      userId,
      tenantId: dto.tenantId,
      facilityId: dto.facilityId ?? null,
      permissionsVersion: context.permissionsVersion,
      isPlatformAdmin: user.isPlatformAdmin === true
    })

    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_EXPIRES_IN_SECONDS,
      context: {
        tenantId: dto.tenantId,
        tenantName: names.tenantName,
        facilityId: dto.facilityId ?? null,
        facilityName: names.facilityName,
        permissionsVersion: context.permissionsVersion
      }
    }
  }

  /**
   * "Olvidé mi contraseña": respuesta idéntica exista o no la cuenta (evita enumerar correos).
   * El enlace es de un solo uso, caduca en 30 minutos y solo se envía a cuentas activas.
   */
  async handleForgotPassword(email: string): Promise<{ message: string }> {
    const response = { message: 'If the account exists, a password reset link has been sent' }
    // Al superar el límite se responde igual (sin 429) para no revelar si la cuenta existe.
    const throttled = await this.securityEvents.isThrottled({
      eventType: 'password_reset_request',
      outcomes: ['success', 'failure'],
      email,
      maxPerEmail: PASSWORD_RESET_MAX_REQUESTS_PER_EMAIL,
      maxPerIp: PASSWORD_RESET_MAX_REQUESTS_PER_IP
    })
    if (throttled) {
      await this.securityEvents.record({ eventType: 'password_reset_request', outcome: 'blocked', email })
      return response
    }

    const user = await this.userService.findByEmailRaw(email)
    if (user && user.status === 'active') {
      await this.passwordResetService.request({ userId: user.id, origin: 'self' })
      await this.securityEvents.record({ eventType: 'password_reset_request', outcome: 'success', email, userId: user.id })
    } else {
      await this.securityEvents.record({
        eventType: 'password_reset_request',
        outcome: 'failure',
        email,
        userId: user?.id ?? null,
        details: { reason: user ? `status_${user.status}` : 'unknown_account' }
      })
    }
    return response
  }

  async confirmPasswordReset(token: string, password: string): Promise<void> {
    const throttled = await this.securityEvents.isThrottled({
      eventType: 'password_reset_confirm',
      outcomes: ['failure'],
      maxPerIp: PASSWORD_RESET_MAX_FAILED_CONFIRMS_PER_IP
    })
    if (throttled) {
      await this.securityEvents.record({ eventType: 'password_reset_confirm', outcome: 'blocked' })
      throw this.securityEvents.tooManyRequests()
    }
    try {
      const userId = await this.passwordResetService.confirm(token, password)
      await this.securityEvents.record({ eventType: 'password_reset_confirm', outcome: 'success', userId })
    } catch (error) {
      await this.securityEvents.record({ eventType: 'password_reset_confirm', outcome: 'failure', details: { reason: (error as Error).message } })
      throw error
    }
  }

  private signAccessToken(payload: Omit<IJwtPayload, 'tokenType'>): Promise<string> {
    return this.jwtService.signAsync({ ...payload, tokenType: 'access' })
  }
}
