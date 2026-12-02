import {
  findOrphans,
  KNOWN_PUBLIC_IDS_SQL,
  knownPublicIds,
  RETENTION_GROUPS_SQL,
  retentionGroups,
  retentionYearsFrom,
  tenantTotals,
  tenantTotalsFromGroups
} from './retention-queries'

const raw = (tenant: string, name: string, kind: string, state: string, files: number, bytes: string | null, expired: number) => ({
  tenant_id: tenant,
  tenant_name: name,
  kind,
  state,
  files,
  bytes,
  oldest_retain_until: expired ? '2020-01-01' : null,
  expired
})

describe('retention-queries', () => {
  it('retentionYearsFrom: valor positivo o 15 por defecto', () => {
    expect(retentionYearsFrom('10')).toBe(10)
    expect(retentionYearsFrom(undefined)).toBe(15)
    expect(retentionYearsFrom('0')).toBe(15)
    expect(retentionYearsFrom('x')).toBe(15)
  })

  it('retentionGroups pasa los años como parámetro y tipa las filas', async () => {
    const query = jest.fn().mockResolvedValue([raw('t1', 'A', 'patient_document', 'voided', 2, '300', 1)])
    const rows = await retentionGroups(query, 15)
    expect(query).toHaveBeenCalledWith(RETENTION_GROUPS_SQL, [15])
    expect(rows).toEqual([
      {
        tenantId: 't1',
        tenantName: 'A',
        kind: 'patient_document',
        state: 'voided',
        files: 2,
        bytes: '300',
        oldestRetainUntil: '2020-01-01',
        expired: 1
      }
    ])
  })

  it('la consulta agrupa por id de hospital (no solo por nombre) y cuenta vencidos en todos los estados', () => {
    expect(RETENTION_GROUPS_SQL).toMatch(/GROUP BY t\.id, t\.name, f\.kind, f\.state/)
    expect(RETENTION_GROUPS_SQL).toMatch(/count\(\*\) FILTER \(WHERE f\.last_at \+ make_interval\(years => \$1\) < now\(\)\)/)
  })

  it('tenantTotalsFromGroups: anulados + órdenes canceladas suman como anulados; vencidos de todos los estados', () => {
    const groups = [
      raw('t1', 'A', 'order_attachment', 'cancelled_order', 2, '200', 1),
      raw('t1', 'A', 'order_attachment', 'active', 4, '400', 0),
      raw('t1', 'A', 'patient_document', 'voided', 1, '50', 1),
      raw('t1', 'A', 'patient_document', 'active', 3, '9007199254740993', 2),
      raw('t2', 'A', 'patient_document', 'active', 1, '10', 0),
      raw('t3', 'B', 'patient_document', 'voided', 1, '5', 0)
    ]
    return retentionGroups(jest.fn().mockResolvedValue(groups), 15).then(rows =>
      expect(tenantTotalsFromGroups(rows)).toEqual([
        { tenantId: 't1', tenantName: 'A', activeFiles: 7, activeBytes: 400 + 9007199254740993, voidedFiles: 3, voidedBytes: 250, expiredFiles: 4 },
        { tenantId: 't2', tenantName: 'A', activeFiles: 1, activeBytes: 10, voidedFiles: 0, voidedBytes: 0, expiredFiles: 0 },
        { tenantId: 't3', tenantName: 'B', activeFiles: 0, activeBytes: 0, voidedFiles: 1, voidedBytes: 5, expiredFiles: 0 }
      ])
    )
  })

  it('tenantTotals sin archivos devuelve lista vacía', async () => {
    await expect(tenantTotals(jest.fn().mockResolvedValue([]), 15)).resolves.toEqual([])
  })

  it('knownPublicIds y findOrphans', async () => {
    const query = jest.fn().mockResolvedValue([{ public_id: 'hospital/a/1' }, { public_id: 'hospital/a/2' }])
    const known = await knownPublicIds(query)
    expect(query).toHaveBeenCalledWith(KNOWN_PUBLIC_IDS_SQL)
    expect(findOrphans(['hospital/a/1', 'hospital/b/9', 'hospital/a/2', 'hospital/c/3'], known)).toEqual(['hospital/b/9', 'hospital/c/3'])
    expect(findOrphans([], known)).toEqual([])
  })
})
