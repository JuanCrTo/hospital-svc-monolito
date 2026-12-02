import { csvCell, parseCsv, undoNeutralization } from './csv.util'

describe('csv.util (catálogo)', () => {
  describe('parseCsv', () => {
    it('lee filas y celdas simples', () => {
      expect(parseCsv('a,b,c\n1,2,3')).toEqual([
        ['a', 'b', 'c'],
        ['1', '2', '3']
      ])
    })

    it('soporta CRLF y CR', () => {
      expect(parseCsv('a,b\r\n1,2\r3,4')).toEqual([
        ['a', 'b'],
        ['1', '2'],
        ['3', '4']
      ])
    })

    it('soporta comillas, comas y saltos de línea dentro de un campo y comillas escapadas', () => {
      expect(parseCsv('"a,b","di ""hola""","l1\nl2"')).toEqual([['a,b', 'di "hola"', 'l1\nl2']])
    })

    it('ignora el BOM inicial y las filas vacías', () => {
      expect(parseCsv('﻿a,b\n\n,\n1,2\n')).toEqual([
        ['a', 'b'],
        ['1', '2']
      ])
    })

    it('conserva celdas vacías intermedias', () => {
      expect(parseCsv('a,,c')).toEqual([['a', '', 'c']])
    })

    it('lanza error si hay comillas sin cerrar', () => {
      expect(() => parseCsv('"abc,def')).toThrow('comillas sin cerrar')
    })

    it('texto vacío = sin filas', () => {
      expect(parseCsv('')).toEqual([])
    })
  })

  describe('csvCell', () => {
    it.each([
      ['=1+1', "'=1+1"],
      ['@x', "'@x"],
      ['+5', "'+5"],
      ['-5', "'-5"],
      ['a,b', '"a,b"'],
      [null, ''],
      [undefined, '']
    ])('%p -> %p', (value, expected) => {
      expect(csvCell(value)).toBe(expected)
    })

    it('serializa fechas en ISO', () => {
      expect(csvCell(new Date('2026-01-01T00:00:00Z'))).toBe('2026-01-01T00:00:00.000Z')
    })
  })

  describe('undoNeutralization', () => {
    it('es el inverso de la neutralización al exportar', () => {
      for (const original of ['=1+1', '@x', '+5', '-5']) {
        expect(undoNeutralization(csvCell(original))).toBe(original)
      }
    })

    it('no toca textos normales', () => {
      expect(undoNeutralization("'hola")).toBe("'hola")
      expect(undoNeutralization('hola')).toBe('hola')
    })
  })
})
