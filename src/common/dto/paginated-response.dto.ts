import { ApiProperty } from '@nestjs/swagger'

export class PaginationMetaDto {
  @ApiProperty({ example: 42 })
  total: number

  @ApiProperty({ example: 20 })
  limit: number

  @ApiProperty({ example: 0 })
  offset: number
}

export interface Paginated<T> {
  items: T[]
  meta: PaginationMetaDto
}

export function paginate<T>(items: T[], total: number, limit: number, offset: number): Paginated<T> {
  return { items, meta: { total, limit, offset } }
}
