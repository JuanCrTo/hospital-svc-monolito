import { isJustificationValid } from './justification.rule'

describe('isJustificationValid (mínimo 20 caracteres, ejemplo TDD 2)', () => {
  it.each<[unknown, boolean, string]>([
    ['a'.repeat(20), true, 'límite: 20'],
    ['a'.repeat(19), false, 'límite: 19'],
    ['a'.repeat(21), true, 'límite: 21'],
    ['', false, 'vacía'],
    [undefined, false, 'ausente'],
    [null, false, 'nula'],
    [12345678901234567890, false, 'no es texto'],
    [' '.repeat(10) + 'a'.repeat(10), false, 'relleno de espacios no cuenta'],
    [' ' + 'a'.repeat(20) + ' ', true, '20 reales rodeados de espacios']
  ])('%p => %p (%s)', (reason, expected) => {
    expect(isJustificationValid(reason)).toBe(expected)
  })
})
