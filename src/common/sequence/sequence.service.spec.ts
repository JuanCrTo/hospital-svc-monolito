import { EntityManager } from 'typeorm'
import { SequenceService } from './sequence.service'

/** El año del consecutivo es el año LOCAL de la sede, no el de UTC. */
describe('SequenceService period by facility time zone', () => {
  const manager = { query: jest.fn().mockResolvedValue([{ last_value: 7 }]) } as unknown as EntityManager
  const service = new SequenceService()

  it('31 Dec 20:00 in Bogotá (already 1 Jan in UTC) belongs to the ending year', async () => {
    const lateNewYearsEve = new Date('2027-01-01T01:00:00Z') // 2026-12-31 20:00 en America/Bogota
    const result = await service.next(manager, 't', 'invoice', { prefix: 'FAC' }, lateNewYearsEve, 'America/Bogota')
    expect(result.period).toBe('2026')
    expect(result.formatted).toBe('FAC-2026-000007')
  })

  it('without a time zone it keeps the previous UTC behavior', async () => {
    const result = await service.next(manager, 't', 'invoice', { prefix: 'FAC' }, new Date('2027-01-01T01:00:00Z'))
    expect(result.period).toBe('2027')
  })
})
