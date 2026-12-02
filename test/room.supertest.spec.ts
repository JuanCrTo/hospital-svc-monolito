import { INestApplication, NotFoundException } from '@nestjs/common'
import * as request from 'supertest'
import { RoomController } from '../src/room/controllers/room.controller'
import { RoomAvailabilityService } from '../src/room/services/room-availability.service'
import { RoomService } from '../src/room/services/room.service'
import { createTestApp, grant, InfraMocks } from './support'

const ROOM_ID = '3f2b8c1e-5d4a-4e6f-8a9b-0c1d2e3f4a5b'
const VALID_ROOM = { code: 'c-101', name: 'Consultorio 101', roomType: 'general_consultation' }

describe('RoomController con guards reales (Supertest, sin base de datos)', () => {
  let app: INestApplication
  let infra: InfraMocks
  let sign: (payload: Record<string, unknown>) => string
  const rooms = { create: jest.fn(), findAll: jest.fn(), findOne: jest.fn(), update: jest.fn() }
  const bearer = (payload: Record<string, unknown> = {}) =>
    `Bearer ${sign({ userId: 'u1', tenantId: 't1', facilityId: 'f1', permissionsVersion: 1, ...payload })}`

  beforeAll(async () => {
    ;({ app, infra, sign } = await createTestApp({
      controllers: [RoomController],
      providers: [
        { provide: RoomService, useValue: rooms },
        { provide: RoomAvailabilityService, useValue: {} }
      ]
    }))
  })
  afterAll(() => app.close())
  beforeEach(() => {
    Object.values(rooms).forEach(mock => mock.mockReset())
    infra.dataSource.query.mockReset().mockResolvedValue([{ status: 'active', is_platform_admin: false }])
    infra.access.resolve.mockReset().mockResolvedValue(grant('room:read', 'room:write'))
  })

  describe('401: autenticación', () => {
    it('sin token', async () => {
      const res = await request(app.getHttpServer()).get('/rooms').expect(401)

      expect(res.body).toMatchObject({ success: false, statusCode: 401 })
      expect(rooms.findAll).not.toHaveBeenCalled()
    })

    it('con token mal firmado', async () => {
      await request(app.getHttpServer()).get('/rooms').set('Authorization', 'Bearer abc.def.ghi').expect(401)
    })

    it('con esquema distinto de Bearer', async () => {
      await request(app.getHttpServer()).get('/rooms').set('Authorization', bearer().replace('Bearer', 'Basic')).expect(401)
    })

    it('con token de restablecimiento de contraseña (tokenType distinto de access)', async () => {
      await request(app.getHttpServer())
        .get('/rooms')
        .set('Authorization', bearer({ tokenType: 'password_reset' }))
        .expect(401)
    })

    it('con usuario bloqueado en la base', async () => {
      infra.dataSource.query.mockResolvedValue([{ status: 'blocked', is_platform_admin: false }])

      await request(app.getHttpServer()).get('/rooms').set('Authorization', bearer()).expect(401)
    })
  })

  describe('403: autorización', () => {
    it('sin el permiso requerido', async () => {
      infra.access.resolve.mockResolvedValue(grant('room:read'))

      const res = await request(app.getHttpServer()).post('/rooms').set('Authorization', bearer()).send(VALID_ROOM).expect(403)

      expect(res.body.message).toBe('Insufficient permissions')
      expect(rooms.create).not.toHaveBeenCalled()
    })

    it('sin hospital activo en el token', async () => {
      await request(app.getHttpServer())
        .get('/rooms')
        .set('Authorization', bearer({ tenantId: null }))
        .expect(403)
    })

    it('con membresía revocada', async () => {
      infra.access.resolve.mockResolvedValue(null)

      await request(app.getHttpServer()).get('/rooms').set('Authorization', bearer()).expect(403)
    })

    it('con permisos modificados tras emitir el token', async () => {
      await request(app.getHttpServer())
        .get('/rooms')
        .set('Authorization', bearer({ permissionsVersion: 0 }))
        .expect(403)
    })

    it('sin sede activa (regla del controlador)', async () => {
      await request(app.getHttpServer())
        .get('/rooms')
        .set('Authorization', bearer({ facilityId: null }))
        .expect(403)
    })
  })

  describe('400: validación (ValidationPipe como en main.ts)', () => {
    it.each([
      ['cuerpo vacío', {}],
      ['tipo de consultorio inválido', { ...VALID_ROOM, roomType: 'cocina' }],
      ['campo no permitido (forbidNonWhitelisted)', { ...VALID_ROOM, tenantId: 'otro' }],
      ['código demasiado largo', { ...VALID_ROOM, code: 'x'.repeat(31) }],
      ['capacidad fuera de rango', { ...VALID_ROOM, capacity: 0 }]
    ])('POST /rooms con %s', async (_n, body) => {
      const res = await request(app.getHttpServer()).post('/rooms').set('Authorization', bearer()).send(body).expect(400)

      expect(res.body).toMatchObject({ success: false, statusCode: 400 })
      expect(rooms.create).not.toHaveBeenCalled()
    })

    it('GET /rooms/:id con un id que no es UUID', async () => {
      await request(app.getHttpServer()).get('/rooms/no-es-uuid').set('Authorization', bearer()).expect(400)
    })
  })

  describe('404', () => {
    it('GET /rooms/:id cuando el servicio no encuentra el consultorio', async () => {
      rooms.findOne.mockRejectedValue(new NotFoundException('Room not found'))

      const res = await request(app.getHttpServer()).get(`/rooms/${ROOM_ID}`).set('Authorization', bearer()).expect(404)

      expect(res.body).toMatchObject({ success: false, statusCode: 404, message: 'Room not found' })
    })
  })

  describe('caminos felices', () => {
    it('POST /rooms responde 201 y pasa el actor del token (no del cliente) al servicio', async () => {
      rooms.create.mockResolvedValue({ id: ROOM_ID, code: 'C-101' })

      const res = await request(app.getHttpServer()).post('/rooms').set('Authorization', bearer()).send(VALID_ROOM).expect(201)

      expect(res.body).toMatchObject({ success: true, statusCode: 201, data: { id: ROOM_ID } })
      expect(rooms.create).toHaveBeenCalledWith(expect.objectContaining(VALID_ROOM), { userId: 'u1', tenantId: 't1', facilityId: 'f1' })
    })

    it('GET /rooms responde 200 con la lista', async () => {
      rooms.findAll.mockResolvedValue([{ id: ROOM_ID }])

      const res = await request(app.getHttpServer()).get('/rooms').query({ status: 'active' }).set('Authorization', bearer()).expect(200)

      expect(res.body.data).toEqual([{ id: ROOM_ID }])
    })

    it('GET /rooms/:id responde 200', async () => {
      rooms.findOne.mockResolvedValue({ id: ROOM_ID })

      const res = await request(app.getHttpServer()).get(`/rooms/${ROOM_ID}`).set('Authorization', bearer()).expect(200)

      expect(rooms.findOne).toHaveBeenCalledWith(ROOM_ID, { userId: 'u1', tenantId: 't1', facilityId: 'f1' })
      expect(res.body.data).toEqual({ id: ROOM_ID })
    })
  })
})
