import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { AuditService } from 'src/common/logging/audit/audit.service'
import {
  CreateLabAnalyteRequestDto,
  CreateLabTestRequestDto,
  LabReferenceRangeRequestDto,
  UpdateLabAnalyteRequestDto,
  UpdateLabTestRequestDto
} from '../dto/request/lab-catalog-request.dto'
import { LabTestResponseDto } from '../dto/response/lab-response.dto'
import { LabActor, LabCatalogFilters } from '../interfaces/lab.interface'
import { mapLabTestToDto } from '../mapper/lab-response.mapper'
import { LabAnalyte } from '../model/lab-analyte.entity'
import { LabReferenceRange } from '../model/lab-reference-range.entity'
import { LabTest } from '../model/lab-test.entity'

/** Catálogo de exámenes, analitos y rangos de referencia. */
@Injectable()
export class LabCatalogService {
  constructor(
    @InjectRepository(LabTest)
    private readonly testRepository: Repository<LabTest>,
    @InjectRepository(LabAnalyte)
    private readonly analyteRepository: Repository<LabAnalyte>,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource
  ) {}

  async create(dto: CreateLabTestRequestDto, actor: LabActor): Promise<LabTestResponseDto> {
    const code = dto.code.trim().toUpperCase()
    if (await this.testRepository.exist({ where: { tenantId: actor.tenantId, code } })) {
      throw new ConflictException(`A lab test with code ${code} already exists`)
    }
    const analyteCodes = (dto.analytes ?? []).map(a => a.code.trim().toUpperCase())
    if (new Set(analyteCodes).size !== analyteCodes.length) throw new BadRequestException('Analyte codes must be unique within the test')

    const saved = await this.auditService.audited(
      async manager => {
        const test = await manager.getRepository(LabTest).save(
          manager.getRepository(LabTest).create({
            tenantId: actor.tenantId,
            code,
            name: dto.name,
            section: dto.section,
            specimenType: dto.specimenType,
            container: dto.container ?? null,
            volumeMl: dto.volumeMl ?? null,
            fastingRequired: dto.fastingRequired ?? false,
            tatHours: dto.tatHours,
            isActive: true
          })
        )
        for (const analyte of dto.analytes ?? []) await this.insertAnalyte(manager, test, analyte)
        return test
      },
      saved => ({
        action: 'CREATE',
        resourceType: 'lab_test',
        resourceId: saved.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { code: saved.code, section: saved.section, analytes: analyteCodes.length }
      })
    )
    return this.findById(saved.id, actor, false)
  }

  async list(filters: LabCatalogFilters, actor: LabActor): Promise<LabTestResponseDto[]> {
    const query = this.testRepository
      .createQueryBuilder('test')
      .leftJoinAndSelect('test.analytes', 'analyte')
      .leftJoinAndSelect('analyte.ranges', 'range')
      .where('test.tenant_id = :tenantId', { tenantId: actor.tenantId })
    if (filters.section) query.andWhere('test.section = :section', { section: filters.section })
    if (filters.active !== undefined) query.andWhere('test.is_active = :active', { active: filters.active })
    if (filters.search) query.andWhere('(test.code ILIKE :search OR test.name ILIKE :search)', { search: `%${filters.search}%` })
    const items = await query.orderBy('test.name', 'ASC').getMany()
    return items.map(mapLabTestToDto)
  }

  async findById(id: string, actor: LabActor, audit = true): Promise<LabTestResponseDto> {
    const test = await this.getOrFail(id, actor)
    if (audit) {
      await this.auditService.record({
        action: 'READ',
        resourceType: 'lab_test',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId
      })
    }
    return mapLabTestToDto(test)
  }

  async update(id: string, dto: UpdateLabTestRequestDto, actor: LabActor): Promise<LabTestResponseDto> {
    const test = await this.getOrFail(id, actor)
    const before = { name: test.name, section: test.section, tatHours: test.tatHours }
    if (dto.name !== undefined) test.name = dto.name
    if (dto.section !== undefined) test.section = dto.section
    if (dto.specimenType !== undefined) test.specimenType = dto.specimenType
    if (dto.container !== undefined) test.container = dto.container
    if (dto.volumeMl !== undefined) test.volumeMl = dto.volumeMl
    if (dto.fastingRequired !== undefined) test.fastingRequired = dto.fastingRequired
    if (dto.tatHours !== undefined) test.tatHours = dto.tatHours
    await this.auditService.audited(
      manager => manager.withRepository(this.testRepository).save(this.stripRelations(test)),
      () => ({
        action: 'UPDATE',
        resourceType: 'lab_test',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: before,
        afterSummary: { fields: Object.keys(dto) }
      })
    )
    return this.findById(id, actor, false)
  }

  async setStatus(id: string, isActive: boolean, actor: LabActor): Promise<LabTestResponseDto> {
    const test = await this.getOrFail(id, actor)
    const before = test.isActive
    test.isActive = isActive
    await this.auditService.audited(
      manager => manager.withRepository(this.testRepository).save(this.stripRelations(test)),
      () => ({
        action: 'STATE_CHANGE',
        resourceType: 'lab_test',
        resourceId: id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        beforeSummary: { isActive: before },
        afterSummary: { isActive }
      })
    )
    return this.findById(id, actor, false)
  }

  async addAnalyte(testId: string, dto: CreateLabAnalyteRequestDto, actor: LabActor): Promise<LabTestResponseDto> {
    const test = await this.getOrFail(testId, actor)
    const code = dto.code.trim().toUpperCase()
    if ((test.analytes ?? []).some(a => a.code === code)) throw new ConflictException(`Analyte ${code} already exists in this test`)
    await this.auditService.audited(
      manager => this.insertAnalyte(manager, test, dto),
      analyte => ({
        action: 'CREATE',
        resourceType: 'lab_analyte',
        resourceId: analyte.id,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { testId, code, ranges: dto.ranges?.length ?? 0 }
      })
    )
    return this.findById(testId, actor, false)
  }

  async updateAnalyte(testId: string, analyteId: string, dto: UpdateLabAnalyteRequestDto, actor: LabActor): Promise<LabTestResponseDto> {
    await this.getOrFail(testId, actor)
    const analyte = await this.analyteRepository.findOne({ where: { id: analyteId, testId, tenantId: actor.tenantId } })
    if (!analyte) throw new NotFoundException('Analyte not found')

    await this.auditService.audited(
      async manager => {
        if (dto.name !== undefined) analyte.name = dto.name
        if (dto.unit !== undefined) analyte.unit = dto.unit
        if (dto.sortOrder !== undefined) analyte.sortOrder = dto.sortOrder
        if (dto.isActive !== undefined) analyte.isActive = dto.isActive
        await manager.getRepository(LabAnalyte).save(analyte)
        if (dto.ranges) {
          // Sustituye los rangos completos del analito
          await manager.getRepository(LabReferenceRange).delete({ analyteId })
          await this.insertRanges(manager, analyteId, dto.ranges)
        }
      },
      () => ({
        action: 'UPDATE',
        resourceType: 'lab_analyte',
        resourceId: analyteId,
        actorUserId: actor.userId,
        tenantId: actor.tenantId,
        facilityId: actor.facilityId,
        afterSummary: { testId, fields: Object.keys(dto) }
      })
    )
    return this.findById(testId, actor, false)
  }

  async getOrFail(id: string, actor: LabActor): Promise<LabTest> {
    const test = await this.testRepository.findOne({
      where: { id, tenantId: actor.tenantId },
      relations: { analytes: { ranges: true } }
    })
    if (!test) throw new NotFoundException('Lab test not found')
    return test
  }

  private async insertAnalyte(manager: EntityManager, test: LabTest, dto: CreateLabAnalyteRequestDto): Promise<LabAnalyte> {
    const repository = manager.getRepository(LabAnalyte)
    const analyte = await repository.save(
      repository.create({
        tenantId: test.tenantId,
        testId: test.id,
        code: dto.code.trim().toUpperCase(),
        name: dto.name,
        unit: dto.unit ?? null,
        sortOrder: dto.sortOrder ?? 0,
        isActive: true
      })
    )
    await this.insertRanges(manager, analyte.id, dto.ranges ?? [])
    return analyte
  }

  private async insertRanges(manager: EntityManager, analyteId: string, ranges: LabReferenceRangeRequestDto[]): Promise<void> {
    if (!ranges.length) return
    for (const range of ranges) this.assertRange(range)
    const repository = manager.getRepository(LabReferenceRange)
    await repository.save(
      ranges.map(range =>
        repository.create({
          analyteId,
          sex: range.sex ?? null,
          ageMinYears: range.ageMinYears ?? null,
          ageMaxYears: range.ageMaxYears ?? null,
          minValue: range.minValue ?? null,
          maxValue: range.maxValue ?? null,
          criticalLow: range.criticalLow ?? null,
          criticalHigh: range.criticalHigh ?? null
        })
      )
    )
  }

  private assertRange(range: LabReferenceRangeRequestDto): void {
    const lte = (a?: number, b?: number) => a === undefined || b === undefined || a <= b
    if (!lte(range.ageMinYears, range.ageMaxYears)) throw new BadRequestException('ageMinYears must be <= ageMaxYears')
    if (!lte(range.minValue, range.maxValue)) throw new BadRequestException('minValue must be <= maxValue')
    if (!lte(range.criticalLow, range.minValue)) throw new BadRequestException('criticalLow must be <= minValue')
    if (!lte(range.maxValue, range.criticalHigh)) throw new BadRequestException('criticalHigh must be >= maxValue')
    if (!lte(range.criticalLow, range.criticalHigh)) throw new BadRequestException('criticalLow must be <= criticalHigh')
  }

  /** Evita que save() intente persistir relaciones cargadas. */
  private stripRelations(test: LabTest): LabTest {
    const copy = { ...test } as Partial<LabTest>
    delete copy.analytes
    return copy as LabTest
  }
}
