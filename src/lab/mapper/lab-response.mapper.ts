import { LabAnalyte } from '../model/lab-analyte.entity'
import { LabReferenceRange } from '../model/lab-reference-range.entity'
import { LabSpecimen } from '../model/lab-specimen.entity'
import { LabTest } from '../model/lab-test.entity'
import { LabAnalyteResponseDto, LabReferenceRangeResponseDto, LabSpecimenResponseDto, LabTestResponseDto } from '../dto/response/lab-response.dto'

export function mapLabRangeToDto(range: LabReferenceRange): LabReferenceRangeResponseDto {
  return {
    id: range.id,
    sex: range.sex,
    ageMinYears: range.ageMinYears,
    ageMaxYears: range.ageMaxYears,
    minValue: range.minValue,
    maxValue: range.maxValue,
    criticalLow: range.criticalLow,
    criticalHigh: range.criticalHigh
  }
}

export function mapLabAnalyteToDto(analyte: LabAnalyte): LabAnalyteResponseDto {
  return {
    id: analyte.id,
    code: analyte.code,
    name: analyte.name,
    unit: analyte.unit,
    sortOrder: analyte.sortOrder,
    isActive: analyte.isActive,
    ranges: (analyte.ranges ?? []).map(mapLabRangeToDto)
  }
}

export function mapLabTestToDto(test: LabTest): LabTestResponseDto {
  return {
    id: test.id,
    code: test.code,
    name: test.name,
    section: test.section,
    specimenType: test.specimenType,
    container: test.container,
    volumeMl: test.volumeMl,
    fastingRequired: test.fastingRequired,
    tatHours: test.tatHours,
    isActive: test.isActive,
    analytes: (test.analytes ?? []).sort((a, b) => a.sortOrder - b.sortOrder).map(mapLabAnalyteToDto),
    createdAt: test.createdAt,
    updatedAt: test.updatedAt
  }
}

export function mapLabSpecimenToDto(specimen: LabSpecimen): LabSpecimenResponseDto {
  return {
    id: specimen.id,
    orderId: specimen.orderId,
    testId: specimen.testId,
    testCode: specimen.test?.code ?? null,
    testName: specimen.test?.name ?? null,
    section: specimen.test?.section ?? null,
    accessionNumber: specimen.accessionNumber,
    specimenType: specimen.specimenType,
    container: specimen.container,
    status: specimen.status,
    collectedBy: specimen.collectedBy,
    collectedAt: specimen.collectedAt,
    receivedBy: specimen.receivedBy,
    receivedAt: specimen.receivedAt,
    processingStartedAt: specimen.processingStartedAt,
    processedAt: specimen.processedAt,
    rejectedBy: specimen.rejectedBy,
    rejectedAt: specimen.rejectedAt,
    rejectionReason: specimen.rejectionReason,
    rejectionNotes: specimen.rejectionNotes,
    recollectionOfId: specimen.recollectionOfId,
    notes: specimen.notes,
    createdAt: specimen.createdAt
  }
}
