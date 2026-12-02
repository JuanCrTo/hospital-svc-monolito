import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, In, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import { assertDifferentActor } from 'src/common/utils/separation-of-duties.util'
import { CreateMedicationRequestDto } from './dto/request/create-medication-request.dto'
import { UpdateMedicationStatusRequestDto } from './dto/request/update-medication-status-request.dto'
import { InventoryItem } from './model/inventory-item.entity'
import { Medication } from './model/medication.entity'
import { StockMovement } from './model/stock-movement.entity'
import { Prescription } from './model/prescription.entity'
import { PrescriptionLine } from './model/prescription-line.entity'
import { Encounter } from 'src/clinical/model/encounter.entity'
import { CreatePrescriptionRequestDto } from './dto/request/create-prescription-request.dto'
import { ReturnPrescriptionRequestDto } from './dto/request/return-prescription-request.dto'
import { PrescriptionResponseDto } from './dto/response/prescription-response.dto'
import { mapInventory, mapMedication } from './mapper/pharmacy-response.mapper'
import { AllergyService } from 'src/allergy/services/allergy.service'
import { normalizeDrugText } from 'src/allergy/utils/drug-class.util'
import { DOSING_OVERRIDE_MIN_LENGTH } from './constants/dosing.constants'
import { UpdateMedicationDosingRequestDto } from './dto/request/update-medication-dosing-request.dto'
import { AllergyConflictResponseDto } from 'src/allergy/dto/response/allergy-response.dto'

/** Justificación mínima para prescribir pese a una alergia registrada. */
export const ALLERGY_OVERRIDE_MIN_LENGTH = 20

export interface DispenseAllocation {
  medicationId: string
  inventoryItemId: string
  lotNumber: string
  expiresOn: string
  quantity: number
  balanceAfter: number
  /** Costo unitario vigente del lote al dispensar (null si el lote no tiene costo). */
  unitCost: number | null
}

export interface DispenseResult {
  prescriptionId: string
  status: 'dispensada'
  allocations: DispenseAllocation[]
  /** Costo total de lo dispensado (suma de cantidad × costo de cada lote). */
  totalCost: number
}

@Injectable()
export class PharmacyService {
  constructor(
    @InjectRepository(Medication) private readonly medications: Repository<Medication>,
    @InjectRepository(InventoryItem) private readonly inventory: Repository<InventoryItem>,
    @InjectRepository(StockMovement) private readonly movements: Repository<StockMovement>,
    @InjectRepository(Prescription) private readonly prescriptions: Repository<Prescription>,
    @InjectRepository(PrescriptionLine) private readonly prescriptionLines: Repository<PrescriptionLine>,
    @InjectRepository(Encounter) private readonly encounters: Repository<Encounter>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly allergyService: AllergyService
  ) {}

  async createMedication(dto: CreateMedicationRequestDto, tenantId: string, actorUserId: string) {
    const saved = await this.auditService.audited(
      manager => {
        if (dto.maxDailyDose !== undefined && !dto.doseUnit) throw new BadRequestException('maxDailyDose requires doseUnit')
        return manager.withRepository(this.medications).save(this.medications.create({ ...dto, tenantId, status: 'active' }))
      },
      created => ({
        action: 'CREATE',
        resourceType: 'medication',
        resourceId: created.id,
        actorUserId,
        tenantId,
        facilityId: null,
        afterSummary: { code: created.code }
      })
    )
    return mapMedication(saved)
  }

  async listMedications(tenantId: string) {
    return (await this.medications.find({ where: { tenantId }, order: { name: 'ASC' } })).map(mapMedication)
  }

  async updateStatus(id: string, dto: UpdateMedicationStatusRequestDto, tenantId: string) {
    const medication = await this.medications.findOne({ where: { id, tenantId } })
    if (!medication) throw new NotFoundException('Medication not found')
    const before = medication.status
    medication.status = dto.status
    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.medications).save(medication),
      updated => ({
        action: 'STATE_CHANGE',
        resourceType: 'medication',
        resourceId: updated.id,
        tenantId,
        facilityId: null,
        beforeSummary: { status: before },
        afterSummary: { status: updated.status }
      })
    )
    return mapMedication(saved)
  }

  async listInventory(tenantId: string, facilityId: string) {
    return (await this.inventory.find({ where: { tenantId, facilityId }, order: { expiresOn: 'ASC' } })).map(mapInventory)
  }

  /**
   * Prescripción con verificación de seguridad DENTRO de la transacción:
   * encuentro abierto (bloqueado contra un cierre simultáneo), medicamentos activos y conflictos de alergia
   * (incluida reactividad cruzada). La justificación de un override queda ligada a la prescripción creada.
   */
  async createPrescription(
    dto: CreatePrescriptionRequestDto,
    tenantId: string,
    facilityId: string,
    actorUserId: string
  ): Promise<PrescriptionResponseDto> {
    return this.dataSource.transaction(async manager => {
      const encounter = await manager
        .getRepository(Encounter)
        .findOne({ where: { id: dto.encounterId, tenantId, facilityId }, lock: { mode: 'pessimistic_read' } })
      if (!encounter) throw new NotFoundException('Encounter not found')
      if (encounter.status !== 'open') throw new ConflictException('Prescription requires an open encounter')

      const medications = await this.assertMedicationsActive(manager, tenantId, dto)
      const conflicts = await this.allergyConflicts(dto, tenantId, encounter.patientId)
      const doseExceeded = this.checkMaxDailyDose(dto, medications)
      const duplicates = await this.checkDuplicateTherapy(manager, dto, medications, tenantId, encounter.patientId)

      const prescription = await manager.getRepository(Prescription).save(
        manager.getRepository(Prescription).create({
          tenantId,
          facilityId,
          encounterId: encounter.id,
          patientId: encounter.patientId,
          prescribedBy: actorUserId,
          instructions: dto.instructions ?? null,
          status: 'activa'
        })
      )
      const savedLines = await manager.getRepository(PrescriptionLine).save(
        dto.lines.map(line =>
          manager.getRepository(PrescriptionLine).create({
            prescriptionId: prescription.id,
            medicationId: line.medicationId,
            doseAmount: line.doseAmount,
            doseUnit: line.doseUnit.trim(),
            route: line.route,
            frequencyHours: line.frequencyHours,
            durationDays: line.durationDays,
            dosage: line.dosage?.trim() || `${line.doseAmount} ${line.doseUnit.trim()} vía ${line.route}`.slice(0, 100),
            frequency: line.frequency?.trim() || `cada ${line.frequencyHours} h por ${line.durationDays} días`.slice(0, 100),
            quantity: line.quantity,
            instructions: line.instructions ?? null
          })
        )
      )

      if (conflicts.length > 0) {
        await this.auditService.record(
          {
            action: 'CREATE',
            resourceType: 'allergy_override',
            resourceId: prescription.id,
            tenantId,
            facilityId,
            actorUserId,
            afterSummary: {
              prescriptionId: prescription.id,
              patientId: encounter.patientId,
              encounterId: encounter.id,
              reason: dto.allergyOverrideReason?.trim(),
              conflicts: conflicts.map(conflict => ({
                medicationId: conflict.medicationId,
                allergyId: conflict.allergyId,
                substance: conflict.substance,
                matchType: conflict.matchType,
                criticality: conflict.criticality
              }))
            }
          },
          manager
        )
      }
      if (doseExceeded.length > 0) {
        await this.auditService.record(
          {
            action: 'CREATE',
            resourceType: 'dose_override',
            resourceId: prescription.id,
            tenantId,
            facilityId,
            actorUserId,
            afterSummary: {
              prescriptionId: prescription.id,
              patientId: encounter.patientId,
              reason: dto.doseOverrideReason?.trim(),
              exceeded: doseExceeded
            }
          },
          manager
        )
      }
      if (duplicates.length > 0) {
        await this.auditService.record(
          {
            action: 'CREATE',
            resourceType: 'duplicate_therapy_override',
            resourceId: prescription.id,
            tenantId,
            facilityId,
            actorUserId,
            afterSummary: {
              prescriptionId: prescription.id,
              patientId: encounter.patientId,
              reason: dto.duplicateTherapyReason?.trim(),
              duplicates
            }
          },
          manager
        )
      }
      await this.auditService.record(
        {
          action: 'CREATE',
          resourceType: 'prescription',
          resourceId: prescription.id,
          tenantId,
          facilityId,
          afterSummary: {
            lineCount: savedLines.length,
            patientId: encounter.patientId,
            allergyOverride: conflicts.length > 0,
            doseOverride: doseExceeded.length > 0,
            duplicateTherapyOverride: duplicates.length > 0
          }
        },
        manager
      )
      return this.toResponse(prescription, savedLines)
    })
  }

  async listPrescriptions(tenantId: string, facilityId: string): Promise<PrescriptionResponseDto[]> {
    const items = await this.prescriptions.find({ where: { tenantId, facilityId }, relations: { lines: true }, order: { createdAt: 'DESC' } })
    return items.map(item => this.toResponse(item, item.lines ?? []))
  }

  /**
   * Dispensación ÚNICA: la prescripción se bloquea (FOR UPDATE) y solo se dispensa si sigue `activa`.
   * Una segunda llamada (secuencial o simultánea) recibe 409 y no vuelve a descontar inventario.
   */
  /**
   * Dispensación ÚNICA con FEFO real:
   * - solo lotes VIGENTES (vencimiento >= hoy en la zona horaria de la sede) y con existencias;
   * - la cantidad se reparte entre lotes del que vence primero al último (un movimiento por lote);
   * - los lotes de todas las líneas se bloquean en UNA consulta ordenada por id: dos dispensaciones simultáneas
   *   siempre bloquean en el mismo orden (sin deadlocks) y la segunda ve las existencias ya descontadas.
   */
  async dispense(prescriptionId: string, tenantId: string, facilityId: string, actorUserId: string): Promise<DispenseResult> {
    return this.dataSource.transaction(async manager => {
      const prescription = await manager
        .getRepository(Prescription)
        .findOne({ where: { id: prescriptionId, tenantId, facilityId }, lock: { mode: 'pessimistic_write' } })
      if (!prescription) throw new NotFoundException('Prescription not found')
      this.assertActive(prescription)
      assertDifferentActor(prescription.prescribedBy, actorUserId, 'the prescriber cannot dispense their own prescription')

      const lines = await manager.getRepository(PrescriptionLine).find({ where: { prescriptionId: prescription.id } })
      const medicationIds = [...new Set(lines.map(line => line.medicationId))]
      const lots: Array<{ id: string; medication_id: string; lot_number: string; expires_on: string; quantity_on_hand: number; unit_cost: string | null }> =
        await manager.query(
          `SELECT i."id", i."medication_id", i."lot_number", to_char(i."expires_on", 'YYYY-MM-DD') AS "expires_on", i."quantity_on_hand", i."unit_cost"
         FROM "inventory_items" i
         JOIN "facilities" f ON f."id" = i."facility_id"
         WHERE i."tenant_id" = $1 AND i."facility_id" = $2 AND i."medication_id" = ANY($3)
           AND i."quantity_on_hand" > 0
           AND i."expires_on" >= (now() AT TIME ZONE f."timezone")::date
         ORDER BY i."id"
         FOR UPDATE OF i`,
          [tenantId, facilityId, medicationIds]
        )
      // FEFO: por medicamento, del lote que vence primero al último.
      const fefo = [...lots].sort((a, b) => a.expires_on.localeCompare(b.expires_on) || a.id.localeCompare(b.id))
      const remainingByLot = new Map(lots.map(lot => [lot.id, Number(lot.quantity_on_hand)]))
      const allocations: DispenseAllocation[] = []
      for (const line of lines) {
        let pending = line.quantity
        for (const lot of fefo) {
          if (pending === 0) break
          if (lot.medication_id !== line.medicationId) continue
          const available = remainingByLot.get(lot.id) ?? 0
          if (available <= 0) continue
          const take = Math.min(available, pending)
          remainingByLot.set(lot.id, available - take)
          allocations.push({
            medicationId: line.medicationId,
            inventoryItemId: lot.id,
            lotNumber: lot.lot_number,
            expiresOn: lot.expires_on,
            quantity: take,
            balanceAfter: available - take,
            unitCost: lot.unit_cost === null ? null : Number(lot.unit_cost)
          })
          pending -= take
        }
        if (pending > 0) {
          const usable = line.quantity - pending
          throw new ConflictException(
            `Insufficient non-expired stock for medication ${line.medicationId}: needed ${line.quantity}, available ${usable} (expired lots are never dispensed)`
          )
        }
      }

      for (const allocation of allocations) {
        // El saldo lo descuenta la BD al insertar el movimiento (trigger stock_movement_apply).
        await manager.getRepository(StockMovement).save(
          manager.getRepository(StockMovement).create({
            tenantId,
            facilityId,
            inventoryItemId: allocation.inventoryItemId,
            movementType: 'dispense',
            quantity: -allocation.quantity,
            balanceAfter: allocation.balanceAfter,
            performedBy: actorUserId,
            reason: 'Prescription dispensing',
            referenceId: prescription.id
          })
        )
      }

      const updated = await manager.update(
        Prescription,
        { id: prescription.id, status: 'activa' },
        { status: 'dispensada', dispensedAt: new Date(), dispensedBy: actorUserId }
      )
      if (updated.affected !== 1) throw new ConflictException('Prescription was modified concurrently')
      await this.auditService.record(
        {
          action: 'STATE_CHANGE',
          resourceType: 'prescription',
          resourceId: prescription.id,
          tenantId,
          facilityId,
          beforeSummary: { status: 'activa' },
          afterSummary: {
            status: 'dispensada',
            lines: lines.length,
            lots: allocations.map(allocation => ({ lot: allocation.lotNumber, expiresOn: allocation.expiresOn, quantity: allocation.quantity }))
          }
        },
        manager
      )
      const totalCost = Math.round(allocations.reduce((sum, a) => sum + a.quantity * (a.unitCost ?? 0), 0) * 100) / 100
      return { prescriptionId: prescription.id, status: 'dispensada' as const, allocations, totalCost }
    })
  }

  /**
   * Devolución de un paciente: reingresa unidades dispensadas al MISMO lote del que salieron, a su costo.
   * - solo prescripciones dispensadas de esta sede; nunca más de lo dispensado por lote (lo garantiza también la BD);
   * - los lotes ya vencidos no reciben devoluciones (esas unidades van a destrucción, fuera de inventario);
   * - si hay varios lotes, se devuelve primero al que vence más tarde.
   */
  async returnDispensed(prescriptionId: string, dto: ReturnPrescriptionRequestDto, tenantId: string, facilityId: string, actorUserId: string) {
    const requested = new Map<string, number>()
    for (const line of dto.lines) requested.set(line.medicationId, (requested.get(line.medicationId) ?? 0) + line.quantity)
    const reason = dto.reason.trim()
    return this.dataSource.transaction(async manager => {
      const prescription = await manager
        .getRepository(Prescription)
        .findOne({ where: { id: prescriptionId, tenantId, facilityId }, lock: { mode: 'pessimistic_write' } })
      if (!prescription) throw new NotFoundException('Prescription not found')
      if (prescription.status !== 'dispensada') throw new ConflictException('Only dispensed prescriptions accept returns')

      const lots: Array<{ id: string; medication_id: string; lot_number: string; expires_on: string; expired: boolean; returnable: number }> =
        await manager.query(
          `SELECT i."id", i."medication_id", i."lot_number", to_char(i."expires_on", 'YYYY-MM-DD') AS "expires_on",
                  i."expires_on" < (now() AT TIME ZONE f."timezone")::date AS "expired",
                  (SELECT COALESCE(-SUM(m."quantity") FILTER (WHERE m."movement_type" = 'dispense'), 0)
                        - COALESCE(SUM(m."quantity") FILTER (WHERE m."movement_type" = 'reversal'), 0)
                   FROM "stock_movements" m WHERE m."inventory_item_id" = i."id" AND m."reference_id" = $1)::int AS "returnable"
           FROM "inventory_items" i
           JOIN "facilities" f ON f."id" = i."facility_id"
           WHERE i."tenant_id" = $2 AND i."facility_id" = $3
             AND EXISTS (SELECT 1 FROM "stock_movements" d WHERE d."inventory_item_id" = i."id" AND d."reference_id" = $1 AND d."movement_type" = 'dispense')
           ORDER BY i."id"
           FOR UPDATE OF i`,
          [prescription.id, tenantId, facilityId]
        )
      const byLatestExpiry = [...lots].sort((a, b) => b.expires_on.localeCompare(a.expires_on) || a.id.localeCompare(b.id))
      const plan: Array<{ lot: (typeof lots)[number]; quantity: number }> = []
      for (const [medicationId, quantity] of requested) {
        const candidates = byLatestExpiry.filter(lot => lot.medication_id === medicationId)
        if (candidates.length === 0) throw new BadRequestException(`Medication ${medicationId} was not dispensed in this prescription`)
        let pending = quantity
        for (const lot of candidates) {
          if (pending === 0) break
          if (lot.expired || lot.returnable <= 0) continue
          const take = Math.min(lot.returnable, pending)
          plan.push({ lot, quantity: take })
          pending -= take
        }
        if (pending > 0) {
          const totalReturnable = candidates.reduce((sum, lot) => sum + Math.max(lot.returnable, 0), 0)
          const usable = candidates.filter(lot => !lot.expired).reduce((sum, lot) => sum + Math.max(lot.returnable, 0), 0)
          throw new ConflictException(
            `Cannot return ${quantity} unit(s) of medication ${medicationId}: ${totalReturnable} still returnable, ${usable} into non-expired lots`
          )
        }
      }

      const movements = manager.getRepository(StockMovement)
      const returned: Array<{ medicationId: string; inventoryItemId: string; lotNumber: string; quantity: number; unitCost: number | null; balanceAfter: number }> = []
      for (const { lot, quantity } of plan) {
        const saved = await movements.save(
          movements.create({
            tenantId,
            facilityId,
            inventoryItemId: lot.id,
            movementType: 'reversal',
            quantity,
            balanceAfter: 0,
            performedBy: actorUserId,
            reason,
            reasonCode: 'devolucion_paciente',
            referenceId: prescription.id
          })
        )
        // Costo y saldo los fija el trigger: se leen de vuelta.
        const stored = await movements.findOneOrFail({ where: { id: saved.id } })
        returned.push({ medicationId: lot.medication_id, inventoryItemId: lot.id, lotNumber: lot.lot_number, quantity, unitCost: stored.unitCost, balanceAfter: stored.balanceAfter })
      }
      const totalCost = Math.round(returned.reduce((sum, r) => sum + r.quantity * (r.unitCost ?? 0), 0) * 100) / 100
      await this.auditService.record(
        {
          action: 'CREATE',
          resourceType: 'prescription_return',
          resourceId: prescription.id,
          tenantId,
          facilityId,
          afterSummary: { reason, totalCost, lots: returned.map(r => ({ lot: r.lotNumber, quantity: r.quantity })) }
        },
        manager
      )
      return { prescriptionId: prescription.id, returned, totalCost }
    })
  }

  /** Anulación con motivo (solo mientras no se haya dispensado). */
  async cancelPrescription(prescriptionId: string, reason: string, tenantId: string, facilityId: string, actorUserId: string) {
    return this.dataSource.transaction(async manager => {
      const prescription = await manager
        .getRepository(Prescription)
        .findOne({ where: { id: prescriptionId, tenantId, facilityId }, lock: { mode: 'pessimistic_write' } })
      if (!prescription) throw new NotFoundException('Prescription not found')
      this.assertActive(prescription)
      const cleanReason = reason.trim()
      await manager.update(
        Prescription,
        { id: prescription.id, status: 'activa' },
        { status: 'anulada', cancelledAt: new Date(), cancelledBy: actorUserId, cancelReason: cleanReason }
      )
      await this.auditService.record(
        {
          action: 'STATE_CHANGE',
          resourceType: 'prescription',
          resourceId: prescription.id,
          tenantId,
          facilityId,
          beforeSummary: { status: 'activa' },
          afterSummary: { status: 'anulada', reason: cleanReason }
        },
        manager
      )
      const lines = await manager.getRepository(PrescriptionLine).find({ where: { prescriptionId: prescription.id } })
      const reloaded = await manager.getRepository(Prescription).findOneOrFail({ where: { id: prescription.id } })
      return this.toResponse(reloaded, lines)
    })
  }

  private assertActive(prescription: Prescription): void {
    if (prescription.status === 'dispensada') throw new ConflictException('Prescription has already been dispensed')
    if (prescription.status === 'anulada') throw new ConflictException('Prescription has been cancelled')
  }

  private async assertMedicationsActive(
    manager: EntityManager,
    tenantId: string,
    dto: CreatePrescriptionRequestDto
  ): Promise<Map<string, Medication>> {
    const ids = [...new Set(dto.lines.map(line => line.medicationId))]
    if (ids.length === 0) throw new BadRequestException('A prescription needs at least one line')
    const found = await manager.getRepository(Medication).find({ where: { tenantId, id: In(ids) } })
    const missing = ids.filter(id => !found.some(medication => medication.id === id))
    if (missing.length) throw new NotFoundException(`Medication not found: ${missing.join(', ')}`)
    const inactive = found.filter(medication => medication.status !== 'active')
    if (inactive.length) throw new ConflictException(`Inactive medication cannot be prescribed: ${inactive.map(m => m.name).join(', ')}`)
    return new Map(found.map(medication => [medication.id, medication]))
  }

  /**
   * Dosis diaria = dosis × (24 / intervalo). Si el medicamento tiene tope diario, la unidad debe coincidir y superarlo
   * exige `doseOverrideReason` (dosis de carga, protocolos...). Devuelve los excesos justificados para auditarlos.
   */
  private checkMaxDailyDose(dto: CreatePrescriptionRequestDto, medications: Map<string, Medication>) {
    const exceeded: Array<{ medicationId: string; medicationName: string; dailyDose: number; maxDailyDose: number; unit: string }> = []
    for (const line of dto.lines) {
      const medication = medications.get(line.medicationId)
      if (!medication?.maxDailyDose || !medication.doseUnit) continue
      if (line.doseUnit.trim().toLowerCase() !== medication.doseUnit.trim().toLowerCase()) {
        throw new BadRequestException(`Dose of ${medication.name} must be expressed in ${medication.doseUnit} (its maximum daily dose unit)`)
      }
      const dailyDose = Math.round(((line.doseAmount * 24) / line.frequencyHours) * 1000) / 1000
      if (dailyDose > medication.maxDailyDose) {
        exceeded.push({
          medicationId: medication.id,
          medicationName: medication.name,
          dailyDose,
          maxDailyDose: medication.maxDailyDose,
          unit: medication.doseUnit
        })
      }
    }
    if (exceeded.length && (dto.doseOverrideReason?.trim().length ?? 0) < DOSING_OVERRIDE_MIN_LENGTH) {
      throw new ConflictException({
        message:
          `Maximum daily dose exceeded: ${exceeded.map(e => `${e.medicationName} ${e.dailyDose} ${e.unit}/día (máx. ${e.maxDailyDose})`).join('; ')}. ` +
          `Provide doseOverrideReason (min. ${DOSING_OVERRIDE_MIN_LENGTH} characters) to prescribe anyway.`,
        exceeded
      })
    }
    return exceeded
  }

  /**
   * Duplicidad terapéutica: el mismo principio activo dos veces en la fórmula, o ya presente en otra fórmula ACTIVA
   * del paciente. Exige `duplicateTherapyReason`. La comparación es por componente (p. ej. "amoxicilina + clavulanato").
   */
  private async checkDuplicateTherapy(
    manager: EntityManager,
    dto: CreatePrescriptionRequestDto,
    medications: Map<string, Medication>,
    tenantId: string,
    patientId: string
  ) {
    const components = (ingredient: string) =>
      ingredient
        .split(/\+|\/|,|;|\sy\s/i)
        .map(part => normalizeDrugText(part))
        .filter(Boolean)
    const duplicates: Array<{ ingredient: string; medicationId: string; existingPrescriptionId: string | null }> = []
    // componente → medicamento de la primera línea que lo trae (una repetición en otra línea es duplicidad).
    const seen = new Map<string, string>()
    for (const line of dto.lines) {
      const medication = medications.get(line.medicationId)
      if (!medication) continue
      for (const component of new Set(components(medication.activeIngredient))) {
        if (seen.has(component)) duplicates.push({ ingredient: component, medicationId: medication.id, existingPrescriptionId: null })
        else seen.set(component, medication.id)
      }
    }
    const active: Array<{ prescription_id: string; active_ingredient: string }> = await manager.query(
      `SELECT DISTINCT p."id" AS "prescription_id", m."active_ingredient"
       FROM "prescriptions" p
       JOIN "prescription_lines" l ON l."prescription_id" = p."id"
       JOIN "medications" m ON m."id" = l."medication_id"
       WHERE p."tenant_id" = $1 AND p."patient_id" = $2 AND p."status" = 'activa'`,
      [tenantId, patientId]
    )
    for (const row of active) {
      for (const component of components(row.active_ingredient)) {
        const medicationId = seen.get(component)
        if (medicationId) duplicates.push({ ingredient: component, medicationId, existingPrescriptionId: row.prescription_id })
      }
    }
    if (duplicates.length && (dto.duplicateTherapyReason?.trim().length ?? 0) < DOSING_OVERRIDE_MIN_LENGTH) {
      throw new ConflictException({
        message:
          `Therapeutic duplication: ${[...new Set(duplicates.map(d => d.ingredient))].join(', ')} already prescribed. ` +
          `Provide duplicateTherapyReason (min. ${DOSING_OVERRIDE_MIN_LENGTH} characters) to prescribe anyway.`,
        duplicates
      })
    }
    return duplicates
  }

  /** Configura unidad de dosis y dosis máxima diaria del medicamento (base de la validación de dosificación). */
  async updateDosing(id: string, dto: UpdateMedicationDosingRequestDto, tenantId: string) {
    const medication = await this.medications.findOne({ where: { id, tenantId } })
    if (!medication) throw new NotFoundException('Medication not found')
    const before = { doseUnit: medication.doseUnit, maxDailyDose: medication.maxDailyDose }
    medication.doseUnit = dto.doseUnit.trim()
    medication.maxDailyDose = dto.maxDailyDose
    const saved = await this.auditService.audited(
      manager => manager.withRepository(this.medications).save(medication),
      updated => ({
        action: 'UPDATE',
        resourceType: 'medication',
        resourceId: updated.id,
        tenantId,
        facilityId: null,
        beforeSummary: before,
        afterSummary: { doseUnit: updated.doseUnit, maxDailyDose: updated.maxDailyDose }
      })
    )
    return mapMedication(saved)
  }

  /** Seguridad del paciente: no se prescribe un medicamento al que el paciente es alérgico sin justificación explícita. */
  private async allergyConflicts(dto: CreatePrescriptionRequestDto, tenantId: string, patientId: string): Promise<AllergyConflictResponseDto[]> {
    const medicationIds = [...new Set(dto.lines.map(line => line.medicationId))]
    const conflicts = await this.allergyService.checkMedicationsAgainstAllergies(tenantId, patientId, medicationIds)
    if (conflicts.length === 0) return []
    const reason = dto.allergyOverrideReason?.trim() ?? ''
    if (reason.length < ALLERGY_OVERRIDE_MIN_LENGTH) {
      throw new ConflictException({
        message:
          `Allergy conflict: ${conflicts.map(c => `${c.medicationName} ↔ ${c.substance} (${c.matchType})`).join('; ')}. ` +
          `Provide allergyOverrideReason (min. ${ALLERGY_OVERRIDE_MIN_LENGTH} characters) to prescribe anyway.`,
        conflicts: conflicts.map(conflict => ({
          medicationId: conflict.medicationId,
          medicationName: conflict.medicationName,
          allergyId: conflict.allergyId,
          substance: conflict.substance,
          matchType: conflict.matchType,
          allergyClass: conflict.allergyClass,
          medicationClass: conflict.medicationClass,
          criticality: conflict.criticality,
          reactionSeverity: conflict.reactionSeverity
        }))
      })
    }
    return conflicts
  }

  private toResponse(prescription: Prescription, lines: PrescriptionLine[]): PrescriptionResponseDto {
    return {
      id: prescription.id,
      encounterId: prescription.encounterId,
      patientId: prescription.patientId,
      status: prescription.status,
      dispensedAt: prescription.dispensedAt ?? null,
      cancelledAt: prescription.cancelledAt ?? null,
      cancelReason: prescription.cancelReason ?? null,
      createdAt: prescription.createdAt,
      lines: lines.map(line => ({
        medicationId: line.medicationId,
        dosage: line.dosage,
        frequency: line.frequency,
        doseAmount: line.doseAmount ?? null,
        doseUnit: line.doseUnit ?? null,
        route: line.route ?? null,
        frequencyHours: line.frequencyHours ?? null,
        durationDays: line.durationDays ?? null,
        quantity: line.quantity,
        instructions: line.instructions
      }))
    }
  }
}
