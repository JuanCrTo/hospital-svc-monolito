import { BadRequestException } from '@nestjs/common'
import { ComputedLine, InvoiceLineInput, InvoiceTotals } from '../interfaces/billing.interface'

export const toCents = (value: number | null | undefined): number => Math.round(Number(value ?? 0) * 100)

export const fromCents = (cents: number): number => Math.round(cents) / 100

/** Calcula subtotal, descuento, impuesto y total de una línea. */
export function computeLine(line: InvoiceLineInput): ComputedLine {
  const subtotalCents = line.quantity * toCents(line.unitPrice)
  const discountCents = toCents(line.discount)
  if (discountCents > subtotalCents) throw new BadRequestException(`Discount exceeds the line amount for ${line.serviceCode}`)
  const taxable = subtotalCents - discountCents
  const taxCents = Math.round((taxable * Number(line.taxRate ?? 0)) / 100)
  return { subtotalCents, discountCents, taxCents, totalCents: taxable + taxCents }
}

export function sumTotals(lines: ComputedLine[]): InvoiceTotals {
  const totals = lines.reduce(
    (acc, line) => ({
      subtotal: acc.subtotal + line.subtotalCents,
      discountTotal: acc.discountTotal + line.discountCents,
      taxTotal: acc.taxTotal + line.taxCents,
      total: acc.total + line.totalCents
    }),
    { subtotal: 0, discountTotal: 0, taxTotal: 0, total: 0 }
  )
  return {
    subtotal: fromCents(totals.subtotal),
    discountTotal: fromCents(totals.discountTotal),
    taxTotal: fromCents(totals.taxTotal),
    total: fromCents(totals.total)
  }
}
