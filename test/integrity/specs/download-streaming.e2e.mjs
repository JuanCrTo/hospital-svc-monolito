// Descarga de PDF grandes y de varios archivos a la vez: flujo (sin bufferizar), Content-Length, cortes del cliente y memoria de la API.
// Usa FILE_STORAGE_DRIVER=memory (download-streaming.env), con el límite de subida subido a ~25 MB.
import { execSync } from 'child_process'
import { createHash } from 'crypto'
import http from 'http'
import { BASE, call, check, fmt, newEncounter, newPatient, report, setupTenant } from '../lib.mjs'

const MB = 1024 * 1024
const A = await setupTenant('dl', 'admin@t.test', [['doc@t.test', ['physician']]])
const DOC = A.tokens['doc@t.test']
const pid = await newPatient(A.tokens.admin)
const enc = await newEncounter(DOC, pid, 'doc@t.test')

/** RSS (MB) del proceso que escucha en el puerto de la API de prueba. */
const apiPid = execSync(`fuser ${process.env.IT_API_PORT ?? 4999}/tcp 2>/dev/null`)
  .toString()
  .trim()
  .split(/\s+/)[0]
const rss = () => Math.round(Number(execSync(`ps -o rss= -p ${apiPid}`).toString().trim()) / 1024)
const metrics = []
const metric = (name, value) => metrics.push(`METRIC  ${name}: ${value}`)

/** PDF de `size` bytes con contenido variable (para que el hash detecte cualquier byte corrido). */
function bigPdf(size) {
  const buf = Buffer.alloc(size)
  for (let i = 0; i < size; i += 4) buf.writeUInt32LE((i * 2654435761) >>> 0, i)
  Buffer.from('%PDF-1.7\n').copy(buf, 0)
  Buffer.from('\n%%EOF').copy(buf, size - 6)
  return buf
}
const sha = b => createHash('sha256').update(b).digest('hex')

async function upload(name, bytes) {
  const fd = new FormData()
  fd.append('category', 'consent')
  fd.append('title', name)
  fd.append('encounterId', enc)
  fd.append('file', new Blob([bytes], { type: 'application/pdf' }), name)
  const res = await fetch(`${BASE}/patients/${pid}/documents`, { method: 'POST', headers: { authorization: `Bearer ${DOC}` }, body: fd })
  const json = await res.json().catch(() => null)
  return { status: res.status, data: json?.data, message: json?.message }
}
async function download(path) {
  const t0 = performance.now()
  const r = await fetch(`${BASE}${path}`, { headers: { authorization: `Bearer ${DOC}` } })
  const body = Buffer.from(await r.arrayBuffer())
  return {
    status: r.status,
    body,
    ms: Math.round(performance.now() - t0),
    length: r.headers.get('content-length'),
    type: r.headers.get('content-type')
  }
}
const docPath = id => `/patients/${pid}/documents/${id}/download`

// 1. Archivo de 10 MB (límite por defecto) y de ~24 MB (límite subido por env; tope duro de multer 25 MB).
const pdf10 = bigPdf(10 * MB)
const pdf24 = bigPdf(24 * MB)
const u10 = await upload('grande-10.pdf', pdf10)
const u24 = await upload('grande-24.pdf', pdf24)
check('sube PDF de 10 MB → 201', u10.status === 201, fmt(u10))
check('sube PDF de 24 MB (límite por env) → 201', u24.status === 201, fmt(u24))

const rssBefore = rss()
metric('RSS antes de descargar (MB)', rssBefore)
const d10 = await download(docPath(u10.data?.id))
check('10 MB: llega completo e idéntico', d10.status === 200 && sha(d10.body) === sha(pdf10), `${d10.status} ${d10.body.length}`)
check('10 MB: envía Content-Length', d10.length === String(10 * MB), d10.length)
metric('10 MB, una descarga (ms)', d10.ms)
const d24 = await download(docPath(u24.data?.id))
check('24 MB: llega completo e idéntico', d24.status === 200 && sha(d24.body) === sha(pdf24), `${d24.status} ${d24.body.length}`)
check('24 MB: envía Content-Length', d24.length === String(24 * MB), d24.length)
metric('24 MB, una descarga (ms)', d24.ms)

// 2. 20 descargas simultáneas de 10 MB (200 MB en total): todas completas; la memoria de la API no crece con el total.
let peak = rss()
const sampler = setInterval(() => (peak = Math.max(peak, rss())), 50)
const t0 = performance.now()
const many = await Promise.all(Array.from({ length: 20 }, () => download(docPath(u10.data?.id))))
const wall = Math.round(performance.now() - t0)
clearInterval(sampler)
check(
  '20 simultáneas: todas 200 e idénticas',
  many.every(d => d.status === 200 && sha(d.body) === sha(pdf10)),
  many.map(d => `${d.status}/${d.body.length}`).join(',')
)
metric('20 × 10 MB simultáneas, tiempo total (ms)', wall)
metric('20 × 10 MB simultáneas, la más lenta (ms)', Math.max(...many.map(d => d.ms)))
metric('RSS pico durante (MB)', peak)
// Si se bufferizara cada respuesta, 20 × 10 MB sumarían ≥ 200 MB extra.
check('memoria acotada: el pico no crece ≥ 150 MB sobre el inicio', peak - rssBefore < 150, `${rssBefore} → ${peak}`)

// 3. El cliente corta a mitad: la API sigue sana y no acumula descargas colgadas.
const url = new URL(`${BASE}${docPath(u24.data?.id)}`)
const aborts = await Promise.all(
  Array.from(
    { length: 10 },
    () =>
      new Promise(resolve => {
        const req = http.get(url, { headers: { authorization: `Bearer ${DOC}` } }, res => {
          let got = 0
          res.on('data', c => {
            got += c.length
            if (got > 1 * MB) {
              req.destroy()
              resolve(got)
            }
          })
        })
        req.on('error', () => resolve(-1))
      })
  )
)
check(
  '10 descargas cortadas por el cliente a mitad',
  aborts.every(n => n > 0 && n < 24 * MB),
  aborts.join(',')
)
await new Promise(r => setTimeout(r, 500))
const after = await download(docPath(u10.data?.id))
check('tras los cortes, la API sigue descargando bien', after.status === 200 && sha(after.body) === sha(pdf10), `${after.status}`)

// 4. Adjunto de una orden (mismo camino de flujo vía pipeDownload).
const ord = (await call('POST', '/clinical/orders', DOC, { encounterId: enc, orderType: 'lab', code: '902210', name: 'Hemograma' })).data
const fd = new FormData()
fd.append('file', new Blob([pdf10], { type: 'application/pdf' }), 'resultado "lab".pdf')
const ua = await fetch(`${BASE}/clinical/orders/${ord?.id}/attachments`, { method: 'POST', headers: { authorization: `Bearer ${DOC}` }, body: fd })
const att = (await ua.json().catch(() => null))?.data
check('sube adjunto de orden de 10 MB → 201', ua.status === 201 && att?.id, `${ua.status}`)
const da = await fetch(`${BASE}/clinical/orders/${ord?.id}/attachments/${att?.id}/download`, { headers: { authorization: `Bearer ${DOC}` } })
const daBody = Buffer.from(await da.arrayBuffer())
check(
  'adjunto de orden: completo, Content-Length y nombre saneado',
  da.status === 200 &&
    sha(daBody) === sha(pdf10) &&
    da.headers.get('content-length') === String(10 * MB) &&
    /^attachment; filename="resultado [^"]*lab[^"]*\.pdf"$/.test(da.headers.get('content-disposition') ?? ''),
  `${da.status} ${da.headers.get('content-disposition')}`
)
check(
  'adjunto de orden: nosniff y no-store',
  da.headers.get('x-content-type-options') === 'nosniff' && /no-store/.test(da.headers.get('cache-control') ?? '')
)

await new Promise(r => setTimeout(r, 1500))
metric('RSS después (MB)', rss())
console.log(metrics.join('\n'))
report()
