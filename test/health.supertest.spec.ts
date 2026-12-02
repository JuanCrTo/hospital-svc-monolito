import { INestApplication } from '@nestjs/common'
import { DataSource } from 'typeorm'
import * as request from 'supertest'
import { AppController } from '../src/app.controller'
import { AppService } from '../src/app.service'
import { HealthController } from '../src/health/health.controller'
import { createTestApp, InfraMocks } from './support'

describe('GET / y /health (Supertest, sin base de datos)', () => {
  let app: INestApplication
  let infra: InfraMocks

  beforeAll(async () => {
    ;({ app, infra } = await createTestApp({ controllers: [AppController, HealthController], providers: [AppService] }))
  })
  afterAll(() => app.close())
  beforeEach(() => infra.dataSource.query.mockReset().mockResolvedValue([{ '?column?': 1 }]))

  it('GET / es público (no exige token) y responde 200 con el envoltorio estándar', async () => {
    const res = await request(app.getHttpServer()).get('/').expect(200)

    expect(res.body).toMatchObject({ success: true, statusCode: 200, data: 'Hello World!' })
    expect(infra.dataSource.query).not.toHaveBeenCalled()
  })

  it('GET /health/live responde 200 sin token', async () => {
    const res = await request(app.getHttpServer()).get('/health/live').expect(200)

    expect(res.body.data).toEqual({ status: 'ok' })
  })

  it('GET /health/ready responde 200 cuando la base responde', async () => {
    const res = await request(app.getHttpServer()).get('/health/ready').expect(200)

    expect(res.body.data).toEqual({ status: 'ok', database: 'up' })
    expect(infra.dataSource.query).toHaveBeenCalledWith('SELECT 1')
  })

  it('GET /health/ready responde 503 cuando la base falla', async () => {
    infra.dataSource.query.mockRejectedValue(new Error('conn refused'))

    const res = await request(app.getHttpServer()).get('/health/ready').expect(503)

    expect(res.body).toMatchObject({ success: false, statusCode: 503, data: null })
  })

  it('una ruta inexistente responde 404 con el envoltorio de error', async () => {
    const res = await request(app.getHttpServer()).get('/no-existe').expect(404)

    expect(res.body).toMatchObject({ success: false, statusCode: 404, path: '/no-existe' })
  })

  it('el DataSource inyectado es el doble de prueba', () => {
    expect(app.get(DataSource)).toBe(infra.dataSource)
  })
})
