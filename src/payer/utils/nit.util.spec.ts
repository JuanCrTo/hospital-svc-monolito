import { computeNitVerificationDigit, isValidNitVerificationDigit, normalizeName, NIT_PATTERN, parseNit } from './nit.util'

describe('nit.util', () => {
  describe('computeNitVerificationDigit', () => {
    it.each([
      ['900123456', '8'],
      ['800197268', '4'], // DIAN
      ['899999001', '7']
    ])('calcula el dígito de verificación DIAN de %s', (nit, dv) => {
      expect(computeNitVerificationDigit(nit)).toBe(dv)
    })

    it('devuelve 0 o 1 cuando el residuo es 0 o 1 (no 11 - residuo)', () => {
      const digits = Array.from({ length: 200 }, (_, i) => computeNitVerificationDigit(String(900000000 + i)))

      expect(digits.every(d => /^\d$/.test(d))).toBe(true)
      expect(digits).not.toContain('10')
    })
  })

  describe('parseNit', () => {
    it('limpia puntos y espacios y separa el DV', () => {
      expect(parseNit('900.123.456-8')).toEqual({ nit: '900123456', verificationDigit: '8' })
    })

    it('devuelve DV nulo si no viene', () => {
      expect(parseNit(' 900 123 456 ')).toEqual({ nit: '900123456', verificationDigit: null })
    })
  })

  describe('isValidNitVerificationDigit', () => {
    it('acepta el DV correcto y rechaza el incorrecto', () => {
      expect(isValidNitVerificationDigit('800197268', '4')).toBe(true)
      expect(isValidNitVerificationDigit('800197268', '5')).toBe(false)
    })
  })

  describe('NIT_PATTERN', () => {
    it.each([
      ['900123456', true],
      ['12345', false],
      ['1234567890123456', false],
      ['90012345A', false]
    ])('%s -> %s', (value, expected) => {
      expect(NIT_PATTERN.test(value)).toBe(expected)
    })
  })

  describe('normalizeName', () => {
    it('quita tildes, pasa a mayúsculas y colapsa separadores', () => {
      expect(normalizeName('  Clínica   Nuestra-Señora, S.A.S. ')).toBe('CLINICA NUESTRA SENORA S A S')
    })
  })
})
