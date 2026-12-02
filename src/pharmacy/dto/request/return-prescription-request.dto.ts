import { ApiProperty } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMinSize, IsArray, IsInt, IsString, IsUUID, MaxLength, Min, MinLength, ValidateNested } from 'class-validator'

export class ReturnLineRequestDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') medicationId: string
  @ApiProperty({ example: 2 }) @IsInt() @Min(1) quantity: number
}

export class ReturnPrescriptionRequestDto {
  @ApiProperty({ type: [ReturnLineRequestDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReturnLineRequestDto)
  lines: ReturnLineRequestDto[]

  @ApiProperty({ example: 'Paciente suspendió el tratamiento por indicación médica', minLength: 10 })
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason: string
}
