import 'reflect-metadata'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { CreatePatientRequestDto } from './create-patient-request.dto'
import { UpdatePatientRequestDto } from './update-patient-request.dto'

// "Ahora" fijo: 2026-06-15 21:00 en Bogotá == 2026-06-16 02:00 UTC
const NOW = new Date('2026-06-16T02:00:00Z')

const valid = {
  identificationType: 'cedula',
  identification: '1234567890',
  firstname: 'Ana',
  middlename: 'B',
  lastname: 'C',
  secondlastname: 'D',
  birth: '1990-01-01',
  location: 'Calle 1'
}

async function errorsFor(overrides: Record<string, unknown>, cls: new () => object = CreatePatientRequestDto) {
  const dto = plainToInstance(cls, { ...valid, ...overrides })
  const errors = await validate(dto)
  return errors.map(e => ({ property: e.property, constraints: Object.keys(e.constraints ?? {}) }))
}

const props = (errs: { property: string }[]) => errs.map(e => e.property)

describe('CreatePatientRequestDto', () => {
  beforeAll(() => {
    jest.useFakeTimers().setSystemTime(NOW)
  })
  afterAll(() => {
    jest.useRealTimers()
  })

  it('acepta un paciente completo y válido', async () => {
    expect(await errorsFor({})).toEqual([])
  })

  describe('birth: clases de equivalencia y valores límite', () => {
    it.each<[unknown, boolean, string]>([
      ['1990-01-01', true, 'válida'],
      ['2026-06-15', true, 'límite: nace hoy (día local Bogotá)'],
      ['2026-06-16', false, 'límite: mañana local (aunque ya es hoy en UTC)'],
      ['2030-01-01', false, 'futura'],
      ['1896-06-15', true, 'límite: exactamente 130 años'],
      ['1896-06-14', false, 'límite: 130 años y un día'],
      ['1850-01-01', false, 'demasiado antigua (175 años)'],
      ['2026-02-30', false, 'calendario imposible'],
      ['2026-13-01', false, 'mes imposible'],
      ['hola', false, 'formato inválido'],
      ['', false, 'vacía'],
      [undefined, false, 'ausente']
    ])('birth=%p => válida:%p (%s)', async (birth, ok) => {
      const errs = await errorsFor({ birth })
      expect(props(errs).includes('birth')).toBe(!ok)
    })
  })

  describe('identification (MaxLength 40)', () => {
    it.each<[unknown, boolean, string]>([
      ['1', true, 'mínimo 1'],
      ['9'.repeat(40), true, 'límite: 40'],
      ['9'.repeat(41), false, 'límite: 41'],
      ['', false, 'vacío'],
      [undefined, false, 'ausente'],
      [123456, false, 'no es string']
    ])('identification=%p => válida:%p (%s)', async (identification, ok) => {
      expect(props(await errorsFor({ identification })).includes('identification')).toBe(!ok)
    })
  })

  describe.each(['firstname', 'middlename', 'lastname', 'secondlastname'])('%s (MaxLength 120)', field => {
    it.each<[unknown, boolean, string]>([
      ['a', true, 'mínimo'],
      ['a'.repeat(120), true, 'límite: 120'],
      ['a'.repeat(121), false, 'límite: 121'],
      ['', false, 'vacío'],
      [undefined, false, 'ausente'],
      [42, false, 'no es string']
    ])('%p => válido:%p (%s)', async (value, ok) => {
      expect(props(await errorsFor({ [field]: value })).includes(field)).toBe(!ok)
    })
  })

  describe('location (MaxLength 500)', () => {
    it.each([
      ['x', true, 'mínimo'],
      ['x'.repeat(500), true, 'límite: 500'],
      ['x'.repeat(501), false, 'límite: 501'],
      ['', false, 'vacío']
    ])('longitud %#: válido:%p (%s)', async (location, ok) => {
      expect(props(await errorsFor({ location })).includes('location')).toBe(!ok)
    })
  })

  describe('identificationType', () => {
    it.each<[unknown, boolean]>([
      ['cedula', true],
      ['', false],
      [undefined, false]
    ])('%p => válido:%p', async (identificationType, ok) => {
      expect(props(await errorsFor({ identificationType })).includes('identificationType')).toBe(!ok)
    })
  })

  describe('listas anidadas (ArrayMaxSize 20)', () => {
    it.each([
      [20, true],
      [21, false]
    ])('identifiers con %i elementos => válido:%p', async (n, ok) => {
      const identifiers = Array.from({ length: n }, () => ({ system: 's', value: 'v' }))
      const errs = await errorsFor({ identifiers })
      expect(props(errs).includes('identifiers') && errs.find(e => e.property === 'identifiers')!.constraints.includes('arrayMaxSize')).toBe(!ok)
    })
  })

  describe('UpdatePatientRequestDto (parcial)', () => {
    it('acepta un objeto vacío', async () => {
      const dto = plainToInstance(UpdatePatientRequestDto, {})
      expect(await validate(dto)).toEqual([])
    })
    it('si trae birth, aplica las mismas reglas (futura => inválida)', async () => {
      const dto = plainToInstance(UpdatePatientRequestDto, { birth: '2030-01-01' })
      expect(props((await validate(dto)) as { property: string }[])).toContain('birth')
    })
    it('si trae birth de 175 años => inválida', async () => {
      const dto = plainToInstance(UpdatePatientRequestDto, { birth: '1850-01-01' })
      expect(props((await validate(dto)) as { property: string }[])).toContain('birth')
    })
  })
})
