import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common'
import { AppointmentService } from './appointment.service'

const appointment = (overrides: Record<string, unknown> = {}) => ({
  id: 'a1',
  tenantId: 't1',
  facilityId: 'f1',
  patientId: 'p1',
  providerUserId: 'd1',
  status: 'scheduled',
  startsAt: new Date('2030-01-01T10:00:00Z'),
  endsAt: new Date('2030-01-01T10:30:00Z'),
  ...overrides
})

describe('AppointmentService', () => {
  let appointments: { findOne: jest.Mock; createQueryBuilder: jest.Mock }
  let dataSource: { transaction: jest.Mock; query: jest.Mock }
  let audit: { record: jest.Mock }
  let manager: { getRepository: jest.Mock; createQueryBuilder: jest.Mock }
  let updateBuilder: { update: jest.Mock; set: jest.Mock; where: jest.Mock; execute: jest.Mock }
  let service: AppointmentService

  beforeEach(() => {
    appointments = { findOne: jest.fn(), createQueryBuilder: jest.fn() }
    updateBuilder = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 1 })
    }
    manager = { getRepository: jest.fn().mockReturnValue(appointments), createQueryBuilder: jest.fn().mockReturnValue(updateBuilder) }
    dataSource = { transaction: jest.fn(async cb => cb(manager)), query: jest.fn() }
    audit = { record: jest.fn() }
    service = new AppointmentService(appointments as never, {} as never, {} as never, {} as never, {} as never, dataSource as never, audit as never)
  })

  describe('findById', () => {
    it('devuelve la cita mapeada', async () => {
      appointments.findOne.mockResolvedValue(appointment())

      await expect(service.findById('a1', 't1', 'f1')).resolves.toMatchObject({ id: 'a1', providerId: 'd1', status: 'scheduled' })
      expect(appointments.findOne).toHaveBeenCalledWith({ where: { id: 'a1', tenantId: 't1', facilityId: 'f1' } })
    })

    it('responde 404 si no existe en la sede', async () => {
      appointments.findOne.mockResolvedValue(null)

      await expect(service.findById('a1', 't1', 'f1')).rejects.toBeInstanceOf(NotFoundException)
    })

    it('exige una sede activa (403)', async () => {
      await expect(service.findById('a1', 't1', null)).rejects.toBeInstanceOf(ForbiddenException)
      expect(appointments.findOne).not.toHaveBeenCalled()
    })
  })

  describe('findAll', () => {
    const builder = () => {
      const qb = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([appointment()])
      }
      appointments.createQueryBuilder.mockReturnValue(qb)
      return qb
    }

    it('filtra siempre por hospital y sede', async () => {
      const qb = builder()

      const result = await service.findAll('t1', 'f1')

      expect(result).toHaveLength(1)
      expect(qb.where).toHaveBeenCalledWith('appointment.tenant_id = :tenantId', { tenantId: 't1' })
      expect(qb.andWhere).toHaveBeenCalledTimes(1)
    })

    it('agrega un filtro por cada parámetro recibido', async () => {
      const qb = builder()

      await service.findAll('t1', 'f1', { patientId: 'p', providerId: 'd', status: 'scheduled', from: '2030-01-01', to: '2030-02-01' } as never)

      expect(qb.andWhere).toHaveBeenCalledTimes(6)
    })

    it('rechaza fechas inválidas con 400', async () => {
      builder()

      await expect(service.findAll('t1', 'f1', { from: 'no-fecha' } as never)).rejects.toBeInstanceOf(BadRequestException)
    })

    it('exige una sede activa', async () => {
      await expect(service.findAll('t1', '')).rejects.toBeInstanceOf(ForbiddenException)
    })
  })

  describe('cancel', () => {
    it('exige un motivo no vacío (400)', async () => {
      await expect(service.cancel('a1', { reason: '   ' } as never, 't1', 'f1', 'u1')).rejects.toBeInstanceOf(BadRequestException)
      expect(dataSource.transaction).not.toHaveBeenCalled()
    })

    it('cancela una cita agendada, audita y devuelve la cita', async () => {
      appointments.findOne.mockResolvedValueOnce(appointment()).mockResolvedValueOnce(appointment({ status: 'cancelled' }))

      const result = await service.cancel('a1', { reason: ' Paciente enfermo ' } as never, 't1', 'f1', 'u1')

      expect(updateBuilder.set).toHaveBeenCalledWith(expect.objectContaining({ status: 'cancelled', cancellationReason: 'Paciente enfermo' }))
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'STATE_CHANGE', actorUserId: 'u1' }), manager)
      expect(result.status).toBe('cancelled')
    })

    it.each(['cancelled', 'completed', 'checked_in', 'no_show'])('responde 409 si la cita ya está %s', async status => {
      appointments.findOne.mockResolvedValue(appointment({ status }))

      await expect(service.cancel('a1', { reason: 'x' } as never, 't1', 'f1', 'u1')).rejects.toBeInstanceOf(ConflictException)
      expect(updateBuilder.execute).not.toHaveBeenCalled()
    })

    it('responde 409 si otra petición cambió el estado entre la lectura y la escritura', async () => {
      appointments.findOne.mockResolvedValue(appointment())
      updateBuilder.execute.mockResolvedValue({ affected: 0 })

      await expect(service.cancel('a1', { reason: 'x' } as never, 't1', 'f1', 'u1')).rejects.toThrow('modified concurrently')
    })
  })

  describe('máquina de estados de la cita', () => {
    it('complete solo acepta citas con check-in', async () => {
      appointments.findOne.mockResolvedValue(appointment({ status: 'scheduled' }))

      await expect(service.complete('a1', 't1', 'f1', 'u1')).rejects.toThrow('expected checked_in')
    })

    it('complete cierra una cita con check-in', async () => {
      appointments.findOne.mockResolvedValueOnce(appointment({ status: 'checked_in' })).mockResolvedValueOnce(appointment({ status: 'completed' }))

      await expect(service.complete('a1', 't1', 'f1', 'u1')).resolves.toMatchObject({ status: 'completed' })
    })

    it('markNoShow rechaza citas cuya hora aún no llega', async () => {
      appointments.findOne.mockResolvedValue(appointment())

      await expect(service.markNoShow('a1', 't1', 'f1', 'u1')).rejects.toThrow('only be recorded after the appointment time')
    })

    it('markNoShow registra la inasistencia de una cita pasada', async () => {
      const past = appointment({ startsAt: new Date('2020-01-01T10:00:00Z') })
      appointments.findOne
        .mockResolvedValueOnce(past)
        .mockResolvedValueOnce(past)
        .mockResolvedValueOnce({ ...past, status: 'no_show' })

      await expect(service.markNoShow('a1', 't1', 'f1', 'u1')).resolves.toMatchObject({ status: 'no_show' })
    })

    it('checkIn responde 404 si la cita no existe', async () => {
      dataSource.query.mockResolvedValue([])

      await expect(service.checkIn('a1', 't1', 'f1', 'u1')).rejects.toBeInstanceOf(NotFoundException)
    })

    it('checkIn solo se permite el mismo día de la cita (409)', async () => {
      dataSource.query.mockResolvedValue([{ same_day: false }])

      await expect(service.checkIn('a1', 't1', 'f1', 'u1')).rejects.toBeInstanceOf(ConflictException)
    })

    it('checkIn el mismo día pasa la cita a checked_in', async () => {
      dataSource.query.mockResolvedValue([{ same_day: true }])
      appointments.findOne.mockResolvedValueOnce(appointment()).mockResolvedValueOnce(appointment({ status: 'checked_in' }))

      await expect(service.checkIn('a1', 't1', 'f1', 'u1')).resolves.toMatchObject({ status: 'checked_in' })
    })
  })
})
