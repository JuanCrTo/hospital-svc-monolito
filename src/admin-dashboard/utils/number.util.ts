export const int = (v: unknown): number => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? Math.trunc(n) : 0
}
export const hoursSince = (date: Date | string | null): number | null =>
  date ? Math.round(((Date.now() - new Date(date).getTime()) / 3_600_000) * 10) / 10 : null
/** a***@dominio: el panel no necesita el correo completo para ver patrones de ataque. */
export const maskEmail = (email: string | null): string | null => {
  if (!email) return null
  const at = email.indexOf('@')
  return at <= 0 ? '***' : `${email[0]}***${email.slice(at)}`
}
