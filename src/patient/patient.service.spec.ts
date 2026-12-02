import { NotFoundException } from '@nestjs/common'
import { PatientService } from './patient.service'

describe('PatientService', () => {
  let patients: { findOne: jest.Mock; createQueryBuilder: jest.Mock }
  let service: PatientService

  beforeEach(() => {
    patients = { findOne: jest.fn(), createQueryBuilder: jest.fn() }
    service = new PatientService(patients as never, {} as never, {} as never, {} as never, {} as never)
  })

  describe('findById', () => {
    it('busca limitando por hospital (aislamiento multi-tenant) y carga relaciones', async () => {
      patients.findOne.mockResolvedValue({ id: 'p1', tenantId: 't1', firstname: 'Ana' })

      const result = await service.findById('p1', 't1')

      expect(result).toMatchObject({ id: 'p1' })
      expect(patients.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'p1', tenantId: 't1' } }))
    })

    it('responde 404 si el paciente no existe en ese hospital', async () => {
      patients.findOne.mockResolvedValue(null)

      await expect(service.findById('p1', 'otro')).rejects.toBeInstanceOf(NotFoundException)
    })
  })

  describe('findByUserId', () => {
    it('con hospital filtra por usuario y hospital', async () => {
      await service.findByUserId('u1', 't1')

      expect(patients.findOne).toHaveBeenCalledWith({ where: { userId: 'u1', tenantId: 't1' } })
    })

    it('sin hospital filtra solo por usuario', async () => {
      await service.findByUserId('u1')

      expect(patients.findOne).toHaveBeenCalledWith({ where: { userId: 'u1' } })
    })
  })

  describe('findAll', () => {
    const builder = () => {
      const qb = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([])
      }
      patients.createQueryBuilder.mockReturnValue(qb)
      return qb
    }

    it('siempre filtra por hospital', async () => {
      const qb = builder()

      await service.findAll('t1')

      expect(qb.where).toHaveBeenCalledWith('patient.tenant_id = :tenantId', { tenantId: 't1' })
      expect(qb.andWhere).not.toHaveBeenCalled()
    })

    it('agrega un filtro por criterio recibido', async () => {
      const qb = builder()

      await service.findAll('t1', { identification: '1', firstname: 'Ana', lastname: 'Pérez', age: 0 })

      expect(qb.andWhere).toHaveBeenCalledTimes(4)
    })

    it('ignora una edad no numérica', async () => {
      const qb = builder()

      await service.findAll('t1', { age: Number.NaN })

      expect(qb.andWhere).not.toHaveBeenCalled()
    })
  })
})
