// Fase 2 · legal: encuentro cerrado = historia sellada; enmiendas lineales con motivo; garantías en BD.
import { call, check, fmt, ok, report, setupTenant, sql, sqlErr, uid } from '../lib.mjs'

const { tokens } = await setupTenant('lg', 'admin@t.test', [['doc@t.test', ['physician']]])
const D = tokens['doc@t.test'], A = tokens.admin
const pid = (await call('POST', '/patients', A, { identificationType: 'cedula', identification: '9001', firstname: 'P', middlename: 'B', lastname: 'C', secondlastname: 'D', birth: '1990-01-01', location: 'x' })).data.id
const openEnc = async () => (await call('POST', '/clinical/encounters', D, { patientId: pid, providerId: uid('doc@t.test') })).data?.id
const note = (e, extra = {}) => call('POST', `/clinical/encounters/${e}/notes`, D, { noteType: 'evolution', content: 'Evolución estable', ...extra })
const diag = (e, extra = {}) => call('POST', `/clinical/encounters/${e}/diagnoses`, D, { code: 'J18.9', description: 'Neumonía', diagnosisType: 'primary', ...extra })

const E1 = await openEnc()
const N1 = await note(E1)
const D1 = await diag(E1)
const V1 = await call('POST', `/clinical/encounters/${E1}/vital-signs`, D, { heartRate: 80 })
check('open encounter: note, diagnosis and vitals recorded freely', ok(N1) && ok(D1) && ok(V1), `${fmt(N1)} ${fmt(D1)} ${fmt(V1)}`)
const c1 = await call('PATCH', `/clinical/encounters/${E1}/close`, D)
check('close encounter', ok(c1) && c1.data?.status === 'closed' && !!c1.data?.closedAt, fmt(c1))
check('closing twice → 409', (await call('PATCH', `/clinical/encounters/${E1}/close`, D)).status === 409)
const E2 = await openEnc()
await diag(E2)
const dbl = await Promise.all([call('PATCH', `/clinical/encounters/${E2}/close`, D), call('PATCH', `/clinical/encounters/${E2}/close`, D)])
check('two simultaneous closes → exactly one wins', dbl.filter(ok).length === 1 && dbl.filter(r => r.status === 409).length === 1, dbl.map(r => r.status).join(','))
check('only one close audited', sql(`select count(*) from audit_logs where resource_type='encounter' and resource_id='${E2}' and action='STATE_CHANGE'`) === '1')

check('closed: new note → 409', (await note(E1)).status === 409)
check('closed: new diagnosis → 409', (await diag(E1)).status === 409)
check('closed: vitals → 409', (await call('POST', `/clinical/encounters/${E1}/vital-signs`, D, { heartRate: 90 })).status === 409)
check('closed: order → 409', (await call('POST', '/clinical/orders', D, { encounterId: E1, orderType: 'lab', code: '902210', name: 'Hemograma' })).status === 409)
const N2 = await note(E1, { content: 'Corrección: evolución con fiebre', amendsNoteId: N1.data.id, amendmentReason: 'Error de transcripción en la nota original' })
check('closed: amendment with reason IS allowed (the legal correction path)', ok(N2), fmt(N2))
check('amendment without reason → 400', (await note(E1, { amendsNoteId: N2.data?.id })).status === 400)
check('amending an already amended version → 409 (no forks)', (await note(E1, { amendsNoteId: N1.data.id, amendmentReason: 'Segunda corrección sobre el original' })).status === 409)
const N3 = await note(E1, { content: 'Corrección 2', amendsNoteId: N2.data.id, amendmentReason: 'Se precisa la temperatura registrada' })
check('amending the current version continues the chain', ok(N3), fmt(N3))
const D2 = await diag(E1, { code: 'J15.9', description: 'Neumonía bacteriana', amendsDiagnosisId: D1.data.id, amendmentReason: 'Resultado de cultivo confirma etiología bacteriana' })
check('closed: diagnosis amendment allowed', ok(D2), fmt(D2))
const list = (await call('GET', `/clinical/encounters/${E1}/notes`, D)).data ?? []
const byId = Object.fromEntries(list.map(n => [n.id, n]))
check('versions: original superseded by N2, N2 by N3, N3 current',
  byId[N1.data.id]?.supersededById === N2.data.id && byId[N1.data.id]?.isCurrent === false && byId[N2.data.id]?.supersededById === N3.data.id && byId[N3.data.id]?.isCurrent === true)
const dl = (await call('GET', `/clinical/encounters/${E1}/diagnoses`, D)).data ?? []
check('diagnosis versions flagged', dl.find(d => d.id === D1.data.id)?.isCurrent === false && dl.find(d => d.id === D2.data.id)?.isCurrent === true)

const E3 = await openEnc()
const base = await note(E3)
await diag(E3)
const forks = await Promise.all([
  note(E3, { amendsNoteId: base.data.id, amendmentReason: 'Corrección concurrente A del original' }),
  note(E3, { amendsNoteId: base.data.id, amendmentReason: 'Corrección concurrente B del original' })
])
check('two simultaneous amendments of the same version → one wins, other 409', forks.filter(ok).length === 1 && forks.filter(r => r.status === 409).length === 1, forks.map(fmt).join(' | '))

check('DB: closed encounter cannot be reopened', /closed and can no longer change/.test(sqlErr(`update encounters set status='open', closed_at=null, closed_by=null where id='${E1}'`)))
check('DB: closed encounter cannot be edited', /closed and can no longer change/.test(sqlErr(`update encounters set reason='x' where id='${E1}'`)))
const E4 = await openEnc()
check('DB: patient of an open encounter cannot change', /identity/.test(sqlErr(`update encounters set patient_id=gen_random_uuid() where id='${E4}'`)))
check('DB: encounters cannot be deleted', /cannot be deleted/.test(sqlErr(`delete from encounters where id='${E4}'`)))
check('DB: non-amendment insert into a closed encounter is rejected', /only amendments/.test(sqlErr(`insert into clinical_notes (tenant_id, facility_id, encounter_id, author_user_id, note_type, content) select tenant_id, facility_id, id, provider_user_id, 'evolution', 'x' from encounters where id='${E1}'`)))
check('API returns 409 (not 500) for DB integrity rules', (await call('POST', `/clinical/encounters/${E1}/vital-signs`, D, { heartRate: 70 })).status === 409)
report()
