/* Sube las plantillas de correo de src/email/templates/*.html a Mailgun (lee MAILGUN_* de .env).
 * Uso:  node seeds/sync-mailgun-templates.js            → solo muestra qué haría
 *       node seeds/sync-mailgun-templates.js --apply    → crea la plantilla o agrega una versión nueva y la activa
 * Nunca borra: una plantilla existente recibe una versión nueva y la anterior queda en Mailgun. */
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..')
const env = { ...Object.fromEntries(fs.readFileSync(path.join(root, '.env'), 'utf8').split('\n').filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.split('=')[0], l.slice(l.indexOf('=') + 1).trim()])), ...process.env }
const R = require('module').createRequire(path.join(root, 'package.json'))
const FormData = R('form-data')
const Mailgun = R('mailgun.js')
const client = new (Mailgun.default || Mailgun)(FormData).client({ username: 'api', key: env.MAILGUN_API_KEY, url: env.MAILGUN_URL || undefined })
const apply = process.argv.includes('--apply')
const DESCRIPTIONS = {
  'forgot-password': 'Restablecer contraseña (variable resetLink)',
  invitation: 'Invitación de personal o administrador (variable inviteLink)',
  'new-result': 'Resultado nuevo disponible en el portal (variable portalLink; sin datos clínicos)',
  'appointment-reminder': 'Recordatorio de cita (when, facilityName, providerName, portalLink)',
  'appointment-confirmation': 'Cita creada/reprogramada/cancelada (heading, intro, when, facilityName, providerName, portalLink)',
  welcome: 'Bienvenida al crear la cuenta (firstname, loginUrl: /portal/login para pacientes, /login para el personal)'
}
// --only a,b → sube solo esas plantillas
const onlyArg = process.argv.find(a => a.startsWith('--only='))
const ONLY = onlyArg ? new Set(onlyArg.slice(7).split(',')) : null

;(async () => {
  const existing = new Set((await client.domains.domainTemplates.list(env.MAILGUN_DOMAIN)).items.map(t => t.name))
  for (const file of fs.readdirSync(path.join(root, 'src/email/templates')).filter(f => f.endsWith('.html'))) {
    const name = file.replace(/\.html$/, '')
    if (ONLY && !ONLY.has(name)) continue
    const template = fs.readFileSync(path.join(root, 'src/email/templates', file), 'utf8')
    const tag = new Date().toISOString().slice(0, 10) + '-' + Date.now().toString(36)
    const exists = existing.has(name)
    console.log(`${name}: ${exists ? 'agregar versión ' + tag : 'crear'}${apply ? '' : ' (simulación)'}`)
    if (!apply) continue
    if (exists) await client.domains.domainTemplates.createVersion(env.MAILGUN_DOMAIN, name, { template, tag, active: 'yes', comment: 'Sincronizada desde el repositorio' })
    else await client.domains.domainTemplates.create(env.MAILGUN_DOMAIN, { name, description: DESCRIPTIONS[name] ?? name, template, tag, comment: 'Creada desde el repositorio' })
  }
})().catch(e => { console.error('ERROR', e.status ?? '', String(e.message).slice(0, 200)); process.exit(1) })
