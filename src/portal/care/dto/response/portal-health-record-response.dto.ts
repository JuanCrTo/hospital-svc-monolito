import { ApiProperty } from '@nestjs/swagger'
import { AttachmentResponseDto } from 'src/order/dto/response/attachment-response.dto'
import { ImagingStudyResponseDto } from 'src/order/dto/response/imaging-study-response.dto'
import { LabResultResponseDto } from 'src/order/dto/response/lab-result-response.dto'

export class PortalOrderResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  facilityId: string

  @ApiProperty({ enum: ['lab', 'imaging'] })
  orderType: string

  @ApiProperty({ example: '902210' })
  code: string

  @ApiProperty({ example: 'Hemograma completo' })
  name: string

  @ApiProperty({ enum: ['routine', 'urgent', 'stat'] })
  priority: string

  @ApiProperty({ enum: ['requested', 'in_progress', 'completed', 'cancelled'] })
  status: string

  @ApiProperty()
  requestedAt: Date

  @ApiProperty({ nullable: true })
  completedAt: Date | null

  @ApiProperty({ example: true, description: 'Tiene resultados validados disponibles' })
  hasResults: boolean
}

export class PortalOrderDetailResponseDto extends PortalOrderResponseDto {
  @ApiProperty({ type: [LabResultResponseDto] })
  labResults: LabResultResponseDto[]

  @ApiProperty({ type: [ImagingStudyResponseDto] })
  imagingStudies: ImagingStudyResponseDto[]

  @ApiProperty({ type: [AttachmentResponseDto] })
  attachments: AttachmentResponseDto[]
}

export class PortalLabResultResponseDto extends LabResultResponseDto {
  @ApiProperty({ example: 'Hemograma completo' })
  orderName: string
}

export class PortalImagingStudyResponseDto extends ImagingStudyResponseDto {
  @ApiProperty({ example: 'Radiografía de tórax' })
  orderName: string
}

export class PortalPrescriptionLineResponseDto {
  @ApiProperty({ format: 'uuid' })
  medicationId: string

  @ApiProperty({ example: 'Acetaminofén' })
  medicationName: string

  @ApiProperty({ example: '500 mg' })
  concentration: string

  @ApiProperty({ example: '1 tableta' })
  dosage: string

  @ApiProperty({ example: 'Cada 8 horas' })
  frequency: string

  @ApiProperty({ example: 21 })
  quantity: number

  @ApiProperty({ nullable: true })
  instructions: string | null
}

export class PortalPrescriptionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty({ format: 'uuid' })
  facilityId: string

  @ApiProperty({ format: 'uuid' })
  encounterId: string

  @ApiProperty({ nullable: true })
  instructions: string | null

  @ApiProperty()
  createdAt: Date

  @ApiProperty({ type: [PortalPrescriptionLineResponseDto] })
  lines: PortalPrescriptionLineResponseDto[]
}
