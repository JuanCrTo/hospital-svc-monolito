// Fase 2 · 4.4 firma del cierre + carrera cierre/notas (sellado con hora real).
import { call, check, fmt, ok, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const { T, tokens } = await setupTenant('sg', 'admin@t.test', [['doc@t.test', ['physician']], ['local@t.test', ['physician']], ['dir@t.test', ['medical_director']]])
const D = tokens['doc@t.test'], O = tokens['local@t.test'], DIR = tokens['dir@t.test'], A = tokens.admin
check('medical director template includes clinical:close_any',
  sql(`select count(*) from role_permissions rp join roles r on r.id=rp.role_id join permissions p on p.id=rp.permission_id where r.tenant_id='${T.id}' and r.code='medical_director' and p.code='clinical:close_any'`) === '1')
const pid = (await call('POST', '/patients', A, { identificationType: 'cedula', identification: '6001', firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' })).data.id
const openEnc = async () => (await call('POST', '/clinical/encounters', D, { patientId: pid, providerId: uid('doc@t.test') })).data.id
const diag = (e, extra = {}) => call('POST', `/clinical/encounters/${e}/diagnoses`, D, { code: 'J18.9', description: 'Neumonía', diagnosisType: 'primary', ...extra })
const close = (e, token = D) => call('PATCH', `/clinical/encounters/${e}/close`, token)

const E1 = await openEnc()
check('no diagnosis → cannot close (409)', (await close(E1)).status === 409)
await diag(E1, { diagnosisType: 'secondary', code: 'R05', description: 'Tos' })
check('only a secondary diagnosis → cannot close', (await close(E1)).status === 409)
await diag(E1)
check("another physician cannot sign the provider's encounter (403)", (await close(E1, O)).status === 403)
const c1 = await close(E1)
check('provider signs with a current primary diagnosis', ok(c1) && c1.data?.closedBy === uid('doc@t.test') && c1.data?.closeOnBehalfReason === null, fmt(c1))

const E2 = await openEnc()
const P2 = await diag(E2)
await diag(E2, { diagnosisType: 'secondary', code: 'J15.9', description: 'Neumonía bacteriana', amendsDiagnosisId: P2.data.id, amendmentReason: 'Se reclasifica como diagnóstico secundario' })
check('primary superseded by an amendment no longer counts', (await close(E2)).status === 409)
await diag(E2, { code: 'J96.0', description: 'Insuficiencia respiratoria aguda' })
check('physician without clinical:close_any cannot close on behalf (403)', (await call('PATCH', `/clinical/encounters/${E2}/close-on-behalf`, O, { reason: 'El médico tratante no está disponible' })).status === 403)
check('close on behalf needs a reason (min 15)', (await call('PATCH', `/clinical/encounters/${E2}/close-on-behalf`, DIR, { reason: 'corto' })).status === 400)
const ob = await call('PATCH', `/clinical/encounters/${E2}/close-on-behalf`, DIR, { reason: 'Profesional retirado; cierre autorizado por dirección médica' })
check('medical director closes on behalf with reason', ok(ob) && ob.data?.closedBy === uid('dir@t.test') && /dirección médica/.test(ob.data?.closeOnBehalfReason ?? ''), fmt(ob))
check('on-behalf close audited', sql(`select (after_summary->>'onBehalf')||'|'||(after_summary->>'signedBy') from audit_logs where resource_type='encounter' and resource_id='${E2}' and action='STATE_CHANGE'`) === `true|${uid('dir@t.test')}`)
const E3 = await openEnc()
await diag(E3)
check('DB: closing by someone else without reason is rejected', /Only the encounter provider/.test(sqlErr(`update encounters set status='closed', closed_at=now(), closed_by='${uid('local@t.test')}' where id='${E3}'`)))
const E4 = await openEnc()
check('DB: closing without a primary diagnosis is rejected', /primary diagnosis/.test(sqlErr(`update encounters set status='closed', closed_at=now(), closed_by=provider_user_id where id='${E4}'`)))

// Carrera: cierre vs 12 notas simultáneas, 6 veces.
let bad = 0, late = 0
const seen = new Set()
for (let round = 0; round < 6; round++) {
  const E = await openEnc()
  await diag(E)
  const rs = await Promise.all([close(E), ...Array.from({ length: 12 }, (_, i) => call('POST', `/clinical/encounters/${E}/notes`, D, { noteType: 'evolution', content: `n${i}` }))])
  rs.forEach(r => seen.add(r.status))
  if (!rs.every(r => ok(r) || r.status === 409)) bad++
  late += Number(sql(`select count(*) from clinical_notes n join encounters e on e.id=n.encounter_id where e.id='${E}' and n.amends_note_id is null and n.created_at > e.closed_at`))
}
check('close vs concurrent notes (6 rounds): only 2xx/409 responses', bad === 0, [...seen].join(','))
check('no regular note stored after the real sealing time', late === 0, String(late))
report()
