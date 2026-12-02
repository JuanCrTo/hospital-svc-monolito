import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { randomUUID } from 'crypto'
import { DataSource, EntityManager, In } from 'typeorm'
import { AgreementService } from 'src/agreement/services/agreement.service'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { InsuranceCoverage } from 'src/patient/model/insurance-coverage.entity'
import { ServiceAuthorization } from 'src/service-authorization/model/service-authorization.entity'
import { CoverageAffiliationRequestDto, CreateCopayRuleRequestDto, CreateInsuredInvoiceRequestDto } from '../dto/request/insured-billing-request.dto'
import { CopayRule } from '../model/copay-rule.entity'
import { Invoice } from '../model/invoice.entity'
import { InvoiceLine } from '../model/invoice-line.entity'
import { computeLine, fromCents, sumTotals, toCents } from '../utils/money.util'

interface PricedLine {
  serviceCode: string
  description: string
  quantity: number
  unitPriceCents: number
  agreedPriceCents: number | null
  priceOverrideReason: string | null
  serviceType: string | null
  authorizationId: string | null
  patientShareCents: number
  copayKind: string | null
}

const COPAY_LABEL: Record<string, string> = { cuota_moderadora: 'Cuota moderadora', copago: 'Copago' }

/**
 * Facturación de pacientes asegurados (Fase 3 · 8.5–8.7). En UNA transacción:
 * - precio de cada servicio según el convenio vigente con el pagador (desviarse exige motivo auditado);
 * - autorización previa exigida por el convenio/tarifa: aprobada, vigente, del mismo paciente y servicio, con cupo;
 * - copago/cuota moderadora según la afiliación y las reglas del hospital;
 * - genera la cuenta al pagador (con la parte del paciente descontada) y la factura del paciente por su parte.
 * Las autorizaciones se CONSUMEN al emitir la cuenta al pagador (consumeAuthorizations).
 */
@Injectable()
export class InsuredBillingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly agreementService: AgreementService,
    private readonly auditService: AuditService
  ) {}

  async createInsured(dto: CreateInsuredInvoiceRequestDto, tenantId: string, facilityId: string, actorUserId: string) {
    if (!facilityId) throw new ForbiddenException('Active facility context is required')
    return this.dataSource.transaction(async manager => {
      const today = await this.today(manager, facilityId)
      const coverage = await manager
        .getRepository(InsuranceCoverage)
        .findOne({ where: { id: dto.insuranceCoverageId, tenantId, patientId: dto.patientId } })
      if (!coverage) throw new NotFoundException('Insurance coverage not found for this patient')
      if (!coverage.isActive || coverage.validFrom > today || (coverage.validTo && coverage.validTo < today)) {
        throw new ConflictException('Insurance coverage is not active today')
      }
      if (!coverage.payerId) throw new ConflictException('Coverage has no payer; link it with PATCH /payers/coverages/:id first')
      if (!coverage.regime)
        throw new ConflictException(
          'Coverage affiliation (regime) is required to compute copays; set it with PATCH /billing/coverages/:id/affiliation'
        )

      // 8.6: precio pactado por servicio.
      let agreementId: string | null = null
      const priced: PricedLine[] = []
      const authNeeds = new Map<string, number>()
      for (const line of dto.lines) {
        const quote = await this.agreementService.quote(
          { payerId: coverage.payerId, serviceCode: line.serviceCode, date: today, facilityId },
          tenantId
        )
        if (!quote.found || !quote.agreementId) throw new ConflictException(`No active agreement with the payer covers service ${line.serviceCode}`)
        if (agreementId && agreementId !== quote.agreementId)
          throw new ConflictException('All services of an account must belong to the same agreement')
        agreementId = quote.agreementId
        if (quote.maxQuantity !== null && line.quantity > quote.maxQuantity) {
          throw new ConflictException(`Quantity ${line.quantity} exceeds the agreed maximum (${quote.maxQuantity}) for ${line.serviceCode}`)
        }
        const agreedCents = quote.price !== null ? toCents(quote.price) : null
        const requestedCents = line.unitPrice !== undefined ? toCents(line.unitPrice) : agreedCents
        if (requestedCents === null) {
          throw new ConflictException(`Service ${line.serviceCode} is priced by the base manual; send unitPrice with priceOverrideReason`)
        }
        const overrides = agreedCents === null || requestedCents !== agreedCents
        if (overrides && (line.priceOverrideReason?.trim().length ?? 0) < 15) {
          throw new ConflictException(
            `Price of ${line.serviceCode} differs from the agreement (${quote.price ?? 'manual'}); priceOverrideReason (min. 15) is required`
          )
        }
        // 8.7: autorización previa.
        if (quote.requiresAuthorization && !line.authorizationId)
          throw new ConflictException(`Service ${line.serviceCode} requires a prior authorization`)
        if (line.authorizationId) authNeeds.set(line.authorizationId, (authNeeds.get(line.authorizationId) ?? 0) + line.quantity)
        priced.push({
          serviceCode: line.serviceCode,
          description: line.description?.trim() || quote.description || line.serviceCode,
          quantity: line.quantity,
          unitPriceCents: requestedCents,
          agreedPriceCents: agreedCents,
          priceOverrideReason: overrides ? line.priceOverrideReason!.trim() : null,
          serviceType: quote.serviceType ?? null,
          authorizationId: line.authorizationId ?? null,
          patientShareCents: 0,
          copayKind: null
        })
      }
      await this.assertAuthorizations(manager, tenantId, dto.patientId, priced, authNeeds, today)

      // 8.5: parte del paciente.
      await this.applyCopays(manager, tenantId, coverage, priced, today)

      const groupId = randomUUID()
      const payerInvoice = await this.saveInvoice(manager, {
        tenantId,
        facilityId,
        patientId: dto.patientId,
        coverageId: coverage.id,
        appointmentId: dto.appointmentId ?? null,
        billTo: 'payer',
        payerId: coverage.payerId,
        agreementId,
        groupId,
        actorUserId,
        lines: priced.map(line => ({
          serviceCode: line.serviceCode,
          description: line.description,
          quantity: line.quantity,
          unitPrice: fromCents(line.unitPriceCents),
          discount: fromCents(line.patientShareCents),
          agreedPrice: line.agreedPriceCents === null ? null : fromCents(line.agreedPriceCents),
          patientShare: fromCents(line.patientShareCents),
          authorizationId: line.authorizationId,
          priceOverrideReason: line.priceOverrideReason
        }))
      })
      const shareLines = priced.filter(line => line.patientShareCents > 0)
      const patientInvoice = shareLines.length
        ? await this.saveInvoice(manager, {
            tenantId,
            facilityId,
            patientId: dto.patientId,
            coverageId: coverage.id,
            appointmentId: dto.appointmentId ?? null,
            billTo: 'patient',
            payerId: null,
            agreementId: null,
            groupId,
            actorUserId,
            lines: shareLines.map(line => ({
              serviceCode: line.serviceCode,
              description: `${COPAY_LABEL[line.copayKind ?? ''] ?? 'Aporte del usuario'} - ${line.description}`.slice(0, 255),
              quantity: 1,
              unitPrice: fromCents(line.patientShareCents),
              discount: 0,
              agreedPrice: null,
              patientShare: 0,
              authorizationId: null,
              priceOverrideReason: null
            }))
          })
        : null

      await this.auditService.record(
        {
          action: 'CREATE',
          resourceType: 'insured_account',
          resourceId: payerInvoice.id,
          tenantId,
          facilityId,
          afterSummary: {
            accountGroupId: groupId,
            payerInvoiceId: payerInvoice.id,
            patientInvoiceId: patientInvoice?.id ?? null,
            payerId: coverage.payerId,
            agreementId,
            payerTotal: payerInvoice.total,
            patientTotal: patientInvoice?.total ?? 0,
            priceOverrides: priced
              .filter(line => line.priceOverrideReason)
              .map(line => ({ serviceCode: line.serviceCode, reason: line.priceOverrideReason }))
          }
        },
        manager
      )
      return { accountGroupId: groupId, payerInvoiceId: payerInvoice.id, patientInvoiceId: patientInvoice?.id ?? null }
    })
  }

  /**
   * Consume las autorizaciones de una cuenta al pagador al emitirla (misma transacción que la emisión).
   * Bloquea cada autorización: dos cuentas no pueden gastar el mismo cupo.
   */
  async consumeAuthorizations(manager: EntityManager, invoice: Invoice): Promise<void> {
    if (invoice.billTo !== 'payer') return
    const lines = await manager.getRepository(InvoiceLine).find({ where: { invoiceId: invoice.id } })
    const needs = new Map<string, number>()
    for (const line of lines) if (line.authorizationId) needs.set(line.authorizationId, (needs.get(line.authorizationId) ?? 0) + line.quantity)
    if (needs.size === 0) return
    const today = await this.today(manager, invoice.facilityId)
    const ids = [...needs.keys()].sort()
    const authorizations = await manager
      .getRepository(ServiceAuthorization)
      .find({ where: { id: In(ids), tenantId: invoice.tenantId }, order: { id: 'ASC' }, lock: { mode: 'pessimistic_write' } })
    for (const authorization of authorizations) {
      const quantity = needs.get(authorization.id)!
      this.assertUsable(authorization, invoice.patientId, today)
      const remaining = (authorization.approvedQuantity ?? 0) - authorization.consumedQuantity
      if (quantity > remaining) {
        throw new ConflictException(`Authorization ${authorization.authorizationCode} has ${remaining} unit(s) left; ${quantity} needed`)
      }
      authorization.consumedQuantity += quantity
      if (authorization.consumedQuantity === authorization.approvedQuantity) authorization.status = 'consumed'
      await manager.getRepository(ServiceAuthorization).save(authorization)
      await this.auditService.record(
        {
          action: 'UPDATE',
          resourceType: 'service_authorization',
          resourceId: authorization.id,
          tenantId: invoice.tenantId,
          afterSummary: { consumedBy: invoice.id, quantity, consumedQuantity: authorization.consumedQuantity, status: authorization.status }
        },
        manager
      )
    }
    if (authorizations.length !== ids.length) throw new ConflictException('Some authorizations no longer exist')
  }

  // ── Afiliación y reglas ───────────────────────────────────────────────────

  async updateAffiliation(coverageId: string, dto: CoverageAffiliationRequestDto, tenantId: string) {
    return this.auditService
      .audited(
        async manager => {
          const coverage = await manager.getRepository(InsuranceCoverage).findOne({ where: { id: coverageId, tenantId } })
          if (!coverage) throw new NotFoundException('Insurance coverage not found')
          coverage.regime = dto.regime
          coverage.affiliateType = dto.affiliateType ?? null
          coverage.incomeLevel = dto.incomeLevel ?? null
          return manager.getRepository(InsuranceCoverage).save(coverage)
        },
        coverage => ({
          action: 'UPDATE',
          resourceType: 'insurance_coverage',
          resourceId: coverage.id,
          tenantId,
          afterSummary: { regime: coverage.regime, affiliateType: coverage.affiliateType, incomeLevel: coverage.incomeLevel }
        })
      )
      .then(coverage => ({ id: coverage.id, regime: coverage.regime, affiliateType: coverage.affiliateType, incomeLevel: coverage.incomeLevel }))
  }

  async createCopayRule(dto: CreateCopayRuleRequestDto, tenantId: string, actorUserId: string) {
    if (dto.kind === 'cuota_moderadora' && (dto.fixedAmount === undefined || dto.percent !== undefined)) {
      throw new BadRequestException('cuota_moderadora requires fixedAmount (and no percent)')
    }
    if (dto.kind === 'copago' && (dto.percent === undefined || dto.fixedAmount !== undefined))
      throw new BadRequestException('copago requires percent (and no fixedAmount)')
    if (dto.kind === 'exento' && (dto.percent !== undefined || dto.fixedAmount !== undefined))
      throw new BadRequestException('exento takes no amounts')
    return this.auditService.audited(
      manager =>
        manager.getRepository(CopayRule).save(
          manager.getRepository(CopayRule).create({
            tenantId,
            regime: dto.regime,
            affiliateType: dto.affiliateType ?? null,
            incomeLevel: dto.incomeLevel ?? null,
            serviceType: dto.serviceType?.trim() || null,
            kind: dto.kind,
            fixedAmount: dto.fixedAmount ?? null,
            percent: dto.percent ?? null,
            maxPerEvent: dto.maxPerEvent ?? null,
            priority: dto.priority ?? 100,
            validFrom: dto.validFrom.slice(0, 10),
            validTo: dto.validTo?.slice(0, 10) ?? null,
            active: true,
            createdBy: actorUserId
          })
        ),
      rule => ({ action: 'CREATE', resourceType: 'copay_rule', resourceId: rule.id, tenantId, afterSummary: { ...dto } })
    )
  }

  async listCopayRules(tenantId: string) {
    return this.dataSource.getRepository(CopayRule).find({ where: { tenantId }, order: { regime: 'ASC', priority: 'ASC', createdAt: 'ASC' } })
  }

  async deactivateCopayRule(id: string, tenantId: string) {
    return this.auditService.audited(
      async manager => {
        const result = await manager.getRepository(CopayRule).update({ id, tenantId, active: true }, { active: false })
        if (result.affected !== 1) throw new NotFoundException('Active copay rule not found')
        return manager.getRepository(CopayRule).findOneOrFail({ where: { id } })
      },
      rule => ({ action: 'STATE_CHANGE', resourceType: 'copay_rule', resourceId: rule.id, tenantId, afterSummary: { active: false } })
    )
  }

  // ── Internos ──────────────────────────────────────────────────────────────

  private async assertAuthorizations(
    manager: EntityManager,
    tenantId: string,
    patientId: string,
    lines: PricedLine[],
    needs: Map<string, number>,
    today: string
  ): Promise<void> {
    if (needs.size === 0) return
    const authorizations = await manager.getRepository(ServiceAuthorization).find({ where: { id: In([...needs.keys()]), tenantId } })
    const byId = new Map(authorizations.map(a => [a.id, a]))
    for (const line of lines) {
      if (!line.authorizationId) continue
      const authorization = byId.get(line.authorizationId)
      if (!authorization) throw new NotFoundException(`Authorization not found for service ${line.serviceCode}`)
      this.assertUsable(authorization, patientId, today)
      if (authorization.serviceCode.trim() !== line.serviceCode.trim()) {
        throw new ConflictException(
          `Authorization ${authorization.authorizationCode} is for service ${authorization.serviceCode}, not ${line.serviceCode}`
        )
      }
    }
    for (const [id, quantity] of needs) {
      const authorization = byId.get(id)!
      const remaining = (authorization.approvedQuantity ?? 0) - authorization.consumedQuantity
      if (quantity > remaining)
        throw new ConflictException(`Authorization ${authorization.authorizationCode} has ${remaining} unit(s) left; ${quantity} requested`)
    }
  }

  private assertUsable(authorization: ServiceAuthorization, patientId: string, today: string): void {
    if (authorization.patientId !== patientId) throw new ConflictException('Authorization belongs to another patient')
    if (authorization.status !== 'approved') throw new ConflictException(`Authorization is ${authorization.status}, not approved`)
    if ((authorization.validFrom && authorization.validFrom > today) || (authorization.validTo && authorization.validTo < today)) {
      throw new ConflictException(`Authorization ${authorization.authorizationCode} is not valid today`)
    }
  }

  /** Elige la regla por línea y aplica el tope por atención de cada regla. */
  private async applyCopays(
    manager: EntityManager,
    tenantId: string,
    coverage: InsuranceCoverage,
    lines: PricedLine[],
    today: string
  ): Promise<void> {
    const rules = await manager
      .getRepository(CopayRule)
      .createQueryBuilder('r')
      .where('r.tenant_id = :tenantId AND r.active = true AND r.regime = :regime', { tenantId, regime: coverage.regime })
      .andWhere('r.valid_from <= :today AND (r.valid_to IS NULL OR r.valid_to >= :today)', { today })
      .andWhere('(r.affiliate_type IS NULL OR r.affiliate_type = :affiliate)', { affiliate: coverage.affiliateType ?? '' })
      .andWhere('(r.income_level IS NULL OR r.income_level = :level)', { level: coverage.incomeLevel ?? '' })
      .getMany()
    const specificity = (rule: CopayRule) => [rule.affiliateType, rule.incomeLevel, rule.serviceType].filter(Boolean).length
    const usedByRule = new Map<string, number>()
    for (const line of lines) {
      const candidates = rules
        .filter(rule => rule.serviceType === null || rule.serviceType === line.serviceType)
        .sort((a, b) => a.priority - b.priority || specificity(b) - specificity(a))
      const rule = candidates[0]
      if (!rule || rule.kind === 'exento') continue
      const lineTotal = line.quantity * line.unitPriceCents
      let share = rule.kind === 'cuota_moderadora' ? toCents(rule.fixedAmount ?? 0) : Math.round((lineTotal * Number(rule.percent ?? 0)) / 100)
      if (rule.maxPerEvent !== null) {
        const used = usedByRule.get(rule.id) ?? 0
        share = Math.max(0, Math.min(share, toCents(rule.maxPerEvent) - used))
      }
      share = Math.min(share, lineTotal)
      usedByRule.set(rule.id, (usedByRule.get(rule.id) ?? 0) + share)
      line.patientShareCents = share
      line.copayKind = rule.kind
    }
  }

  private async saveInvoice(
    manager: EntityManager,
    input: {
      tenantId: string
      facilityId: string
      patientId: string
      coverageId: string
      appointmentId: string | null
      billTo: 'patient' | 'payer'
      payerId: string | null
      agreementId: string | null
      groupId: string
      actorUserId: string
      lines: Array<{
        serviceCode: string
        description: string
        quantity: number
        unitPrice: number
        discount: number
        agreedPrice: number | null
        patientShare: number
        authorizationId: string | null
        priceOverrideReason: string | null
      }>
    }
  ): Promise<Invoice> {
    const computed = input.lines.map(line =>
      computeLine({
        serviceCode: line.serviceCode,
        description: line.description,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discount: line.discount
      })
    )
    const totals = sumTotals(computed)
    const invoice = await manager.getRepository(Invoice).save(
      manager.getRepository(Invoice).create({
        tenantId: input.tenantId,
        facilityId: input.facilityId,
        patientId: input.patientId,
        status: 'draft',
        insuranceCoverageId: input.coverageId,
        appointmentId: input.appointmentId,
        billTo: input.billTo,
        payerId: input.payerId,
        agreementId: input.agreementId,
        accountGroupId: input.groupId,
        createdBy: input.actorUserId,
        ...totals,
        amountPaid: 0,
        balance: 0
      })
    )
    await manager.getRepository(InvoiceLine).save(
      input.lines.map((line, index) =>
        manager.getRepository(InvoiceLine).create({
          tenantId: input.tenantId,
          invoiceId: invoice.id,
          position: index + 1,
          serviceCode: line.serviceCode,
          description: line.description,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          discount: fromCents(computed[index].discountCents),
          taxRate: 0,
          taxAmount: fromCents(computed[index].taxCents),
          total: fromCents(computed[index].totalCents),
          agreedPrice: line.agreedPrice,
          patientShare: line.patientShare,
          authorizationId: line.authorizationId,
          priceOverrideReason: line.priceOverrideReason
        })
      )
    )
    return invoice
  }

  private async today(manager: EntityManager, facilityId: string): Promise<string> {
    const [row]: Array<{ today: string }> = await manager.query(
      `SELECT to_char((now() AT TIME ZONE "timezone")::date, 'YYYY-MM-DD') AS "today" FROM "facilities" WHERE "id" = $1`,
      [facilityId]
    )
    return row?.today ?? new Date().toISOString().slice(0, 10)
  }
}
