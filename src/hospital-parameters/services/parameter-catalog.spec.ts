import { BadRequestException, ConflictException } from '@nestjs/common'
import { KNOWN_INT_PARAMETERS } from '../constants/known-parameters.constants'
import { ParameterService } from './parameter.service'

const DELIVERY = 'medication_request.delivery_window_days'
const RENEWAL = 'medication_request.renewal_window_days'
const actor = { userId: 'u1', tenantId: 't1', facilityId: null } as never

function build(existing: Array<{ id: string; code: string; is_active: boolean }>) {
  const dataSource = { query: jest.fn().mockResolvedValue(existing) }
  const service = new ParameterService(dataSource as never, {} as never)
  const create = jest.spyOn(service, 'createDefinition').mockResolvedValue({})
  return { service, create, dataSource }
}

describe('ParameterService – plantilla de parámetros conocidos', () => {
  it('el catálogo incluye las ventanas del portal con su defecto, rango y descripción en español', () => {
    const byCode = Object.fromEntries(KNOWN_INT_PARAMETERS.map(k => [k.code, k]))
    expect(byCode[DELIVERY]).toMatchObject({ defaultValue: 30, min: 1, max: 180, area: 'Portal del paciente' })
    expect(byCode[RENEWAL]).toMatchObject({ defaultValue: 90, min: 1, max: 365, area: 'Portal del paciente' })
    for (const k of KNOWN_INT_PARAMETERS) {
      expect(k.code).toMatch(/^[a-z][a-z0-9_.]{2,79}$/)
      expect(k.defaultValue).toBeGreaterThanOrEqual(k.min)
      expect(k.defaultValue).toBeLessThanOrEqual(k.max)
      expect(k.description.length).toBeGreaterThan(20)
    }
  })

  it('marca como instalados los que el hospital ya definió (solo consulta su hospital)', async () => {
    const { service, dataSource } = build([{ id: 'd1', code: DELIVERY, is_active: false }])
    const { items } = await service.catalog(actor)
    expect(dataSource.query.mock.calls[0][1][0]).toBe('t1')
    expect(items.find(i => i.code === DELIVERY)).toMatchObject({ installed: true, definitionId: 'd1', isActive: false })
    expect(items.find(i => i.code === RENEWAL)).toMatchObject({ installed: false, definitionId: null, defaultValue: 90 })
  })

  it('crea solo los que faltan, con el código exacto y el defecto, sin duplicar', async () => {
    const { service, create } = build([{ id: 'd1', code: DELIVERY, is_active: true }])
    const r = await service.applyCatalog(undefined, actor)
    expect(r).toEqual({ created: [RENEWAL], skipped: [DELIVERY] })
    expect(create).toHaveBeenCalledTimes(1)
    expect(create.mock.calls[0][0]).toMatchObject({
      code: RENEWAL,
      valueType: 'int',
      scope: 'hospital',
      defaultValue: 90,
      minValue: 1,
      maxValue: 365,
      isSensitive: false
    })
  })

  it('con codes crea solo los pedidos', async () => {
    const { service, create } = build([])
    expect(await service.applyCatalog([DELIVERY], actor)).toEqual({ created: [DELIVERY], skipped: [] })
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('un conflicto simultáneo (ya creado por otra persona) se reporta como omitido', async () => {
    const { service, create } = build([])
    create.mockRejectedValueOnce(new ConflictException('dup'))
    expect(await service.applyCatalog(undefined, actor)).toEqual({ created: [RENEWAL], skipped: [DELIVERY] })
  })

  it('rechaza códigos que no están en la plantilla', async () => {
    const { service, create } = build([])
    await expect(service.applyCatalog(['otro.codigo'], actor)).rejects.toBeInstanceOf(BadRequestException)
    expect(create).not.toHaveBeenCalled()
  })
})
