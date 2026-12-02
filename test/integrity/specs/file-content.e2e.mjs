// Archivos adjuntos: el CONTENIDO debe coincidir con el tipo declarado (un ejecutable o HTML renombrado como PDF se rechaza antes de tocar el almacenamiento).
import { BASE, call, check, fmt, newPatient, report, setupTenant, sql } from '../lib.mjs'

const A = await setupTenant('fc', 'admin@t.test', [])
const pid = await newPatient(A.tokens.admin)
const docs = sql(`select count(*) from patient_documents`)

async function upload(token, patientId, name, type, bytes, category = 'insurance_card') {
  const fd = new FormData()
  fd.append('category', category)
  fd.append('title', 'Documento de prueba')
  fd.append('file', new Blob([bytes], { type }), name)
  const res = await fetch(`${BASE}/patients/${patientId}/documents`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd })
  let json = null
  try { json = await res.json() } catch {}
  return { status: res.status, message: json?.message }
}
const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64)])
const html = Buffer.from('<html><script>alert(document.cookie)</script></html>')
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)])

const r1 = await upload(A.tokens.admin, pid, 'carne.pdf', 'application/pdf', exe)
check('ejecutable declarado como PDF → 400', r1.status === 400 && /does not match/i.test(JSON.stringify(r1.message)), fmt(r1))
const r2 = await upload(A.tokens.admin, pid, 'foto.png', 'image/png', html)
check('HTML declarado como PNG → 400', r2.status === 400 && /does not match/i.test(JSON.stringify(r2.message)), fmt(r2))
const r3 = await upload(A.tokens.admin, pid, 'carne.pdf', 'application/pdf', png)
check('PNG real declarado como PDF → 400', r3.status === 400, fmt(r3))
const r4 = await upload(A.tokens.admin, pid, 'pagina.html', 'text/html', html)
check('tipo no permitido → 400', r4.status === 400 && /Unsupported/i.test(JSON.stringify(r4.message)), fmt(r4))
const r5 = await upload(A.tokens.admin, pid, 'vacio.pdf', 'application/pdf', Buffer.alloc(0))
check('archivo vacío → 400', r5.status === 400, fmt(r5))
const r6 = await upload(A.tokens.admin, pid, 'sin-firma.pdf', 'application/pdf', Buffer.from('solo texto, no es un PDF'))
check('texto declarado como PDF → 400', r6.status === 400, fmt(r6))
check('ninguno de los rechazados se registró', sql(`select count(*) from patient_documents`) === docs)

// Un PDF real SÍ pasa la validación de contenido (sin credenciales de Cloudinary falla después, al guardar: no es 400 de validación).
const ok = await upload(A.tokens.admin, pid, 'carne.pdf', 'application/pdf', Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF'))
check('PDF real supera la validación (no es un 400)', ok.status !== 400, fmt(ok))
check('sin sesión → 401', (await upload('x', pid, 'a.pdf', 'application/pdf', Buffer.from('%PDF-1.7'))).status === 401)

report()
