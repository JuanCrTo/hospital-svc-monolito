import { ApiProperty } from '@nestjs/swagger'

export class GlosaConceptMetricResponseDto {
  @ApiProperty()
  conceptCode: number

  @ApiProperty()
  conceptName: string

  @ApiProperty()
  count: number

  @ApiProperty()
  amount: number
}

export class ClaimsMetricsResponseDto {
  @ApiProperty({ nullable: true })
  from: string | null

  @ApiProperty({ nullable: true })
  to: string | null

  @ApiProperty({ nullable: true, format: 'uuid' })
  payerId: string | null

  @ApiProperty()
  filingsCount: number

  @ApiProperty({ description: 'Valor radicado' })
  filedAmount: number

  @ApiProperty({ description: 'Valor glosado (bruto)' })
  glosedAmount: number

  @ApiProperty({ description: 'Glosado / radicado × 100' })
  glosedPercentage: number

  @ApiProperty({ description: 'Valor aceptado por el prestador (final si hubo conciliación)' })
  acceptedAmount: number

  @ApiProperty({ description: 'Valor reconocido al prestador en conciliación' })
  recoveredInConciliation: number

  @ApiProperty()
  glosasCount: number

  @ApiProperty({ type: [GlosaConceptMetricResponseDto] })
  glosasByConcept: GlosaConceptMetricResponseDto[]

  @ApiProperty({ nullable: true, description: 'Días promedio entre notificación y respuesta' })
  averageResponseDays: number | null

  @ApiProperty({ description: 'Glosas abiertas con plazo de respuesta vencido' })
  overdueUnansweredGlosas: number
}
