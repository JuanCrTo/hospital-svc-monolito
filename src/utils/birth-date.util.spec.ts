import { calculateAge, checkBirthDate, parseIsoDate } from './birth-date.util'

describe('parseIsoDate (regla a: calendario real)', () => {
  it.each(['2026-01-31', '2024-02-29', '1990-01-01'])('acepta %s', value => {
    expect(parseIsoDate(value)).not.toBeNull()
  })

  it.each(['2026-02-30', '2026-13-01', '2025-02-29', '2026-00-10', '2026-04-31', 'hola', '', '2026-1-1'])('rechaza %s', value => {
    expect(parseIsoDate(value)).toBeNull()
  })
})

describe('calculateAge (regla d: cumpleaños y 29 de febrero)', () => {
  const at = (iso: string) => new Date(`${iso}T12:00:00Z`)

  it.each([
    ['1990-06-15', '2026-06-15', 36], // el día exacto del cumpleaños
    ['1990-06-15', '2026-06-14', 35], // un día antes
    ['1990-06-15', '2026-06-16', 36], // un día después
    ['2026-06-15', '2026-06-15', 0], // nace hoy
    ['2024-02-29', '2025-02-28', 0], // bisiesto: antes del 1 mar
    ['2024-02-29', '2025-03-01', 1], // bisiesto: se cumple el 1 mar
    ['2024-02-29', '2028-02-29', 4]
  ])('nacido %s, hoy %s => %i años', (birth, today, expected) => {
    expect(calculateAge(birth, at(today))).toBe(expected)
  })
})

describe('calculateAge: borde de medianoche y zona horaria (bug "la edad cambia un día antes en Bogotá")', () => {
  // 2026-06-15 21:00 en Bogotá (UTC-5) == 2026-06-16 02:00 UTC
  const bogota2100 = new Date('2026-06-16T02:00:00Z')

  it('el día anterior al cumpleaños en Bogotá, aunque en UTC ya sea el cumpleaños, aún no cumple', () => {
    expect(calculateAge('1990-06-16', bogota2100, 'America/Bogota')).toBe(35)
  })

  it('el día del cumpleaños local sí cumple (21:00 Bogotá)', () => {
    expect(calculateAge('1990-06-15', bogota2100, 'America/Bogota')).toBe(36)
  })

  it('con otra zona (UTC) el mismo instante ya es el día siguiente', () => {
    expect(calculateAge('1990-06-16', bogota2100, 'UTC')).toBe(36)
  })

  it('5 minutos después de la medianoche local ya cambia el día', () => {
    expect(calculateAge('1990-06-16', new Date('2026-06-16T05:05:00Z'), 'America/Bogota')).toBe(36)
  })

  it('un recién nacido con fecha futura nunca da edad negativa', () => {
    expect(calculateAge('2030-01-01', new Date('2026-06-16T12:00:00Z'), 'America/Bogota')).toBe(0)
  })

  it('entrada inválida da 0, no NaN', () => {
    expect(calculateAge('2026-02-30', new Date(), 'America/Bogota')).toBe(0)
  })
})

describe('checkBirthDate (reglas a, b, c: clases de equivalencia y valores límite)', () => {
  // 2026-06-15 21:00 en Bogotá == 2026-06-16 02:00 UTC
  const now = new Date('2026-06-16T02:00:00Z')

  it.each([
    ['1990-01-01', 'valid'], // clase válida
    ['2026-06-15', 'valid'], // límite: nace "hoy" (día local)
    ['2026-06-16', 'future'], // límite: "mañana" local (hoy en UTC, pero no en Bogotá)
    ['2026-06-14', 'valid'], // límite: ayer
    ['2030-01-01', 'future'], // clase futura
    ['1896-06-15', 'valid'], // límite: exactamente 130 años
    ['1896-06-14', 'too_old'], // límite: 130 años y un día
    ['1896-06-16', 'valid'], // 129 años y 364 días
    ['1850-01-01', 'too_old'], // clase demasiado antigua (hace 175 años)
    ['2026-02-30', 'impossible_date'],
    ['2026-13-01', 'impossible_date'],
    ['hola', 'invalid_format'],
    ['', 'invalid_format'],
    ['2026-06-15T10:00:00Z', 'valid'], // ISO con hora: se usa la parte de fecha
    [null, 'invalid_format'],
    [19900101, 'invalid_format']
  ])('%p => %s', (value, expected) => {
    expect(checkBirthDate(value, now, 'America/Bogota')).toBe(expected)
  })
})
