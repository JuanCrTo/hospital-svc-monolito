import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiBody, ApiConsumes, ApiOperation, ApiProduces } from '@nestjs/swagger'
import { Response } from 'express'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { UploadedFileLike } from 'src/common/storage/interfaces/file-storage.interface'
import { pipeDownload } from 'src/common/storage/utils/file.util'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { PatientDocumentService } from '../patient-document.service'
import { PATIENT_DOCUMENT_UPLOAD_LIMIT_BYTES } from '../constants/patient-document.constants'
import { UploadPatientDocumentMultipartDto, UploadPatientDocumentRequestDto } from '../dto/request/upload-patient-document-request.dto'
import { PatientDocumentQueryRequestDto } from '../dto/request/patient-document-query-request.dto'
import { ClinicalDocumentResponseDto, PatientDocumentResponseDto } from '../dto/response/patient-document-response.dto'

@PatientPortalEndpoint()
@Controller('portal/documents')
export class PatientDocumentPortalController {
  constructor(private readonly documentService: PatientDocumentService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis documentos (cargados por mí o por el hospital)' })
  @ApiStandardResponse(PatientDocumentResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentPatient() patient: PatientContext, @Query() query: PatientDocumentQueryRequestDto): Promise<PatientDocumentResponseDto[]> {
    return this.documentService.list(patient.tenantId, patient.patientId, query, { portal: true })
  }

  @Post()
  @HttpCode(201)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: PATIENT_DOCUMENT_UPLOAD_LIMIT_BYTES } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: UploadPatientDocumentMultipartDto })
  @ApiOperation({ summary: 'Cargar un documento (carné EPS, resultados externos, etc.)' })
  @ApiStandardResponse(PatientDocumentResponseDto, 201)
  @ApiStandardError()
  async upload(
    @CurrentPatient() patient: PatientContext,
    @Body() dto: UploadPatientDocumentRequestDto,
    @UploadedFile() file: UploadedFileLike
  ): Promise<PatientDocumentResponseDto> {
    return this.documentService.upload(
      { ...dto, encounterId: undefined, tenantId: patient.tenantId, patientId: patient.patientId, uploadedBy: patient.userId, source: 'patient' },
      file
    )
  }

  @Get('clinical')
  @HttpCode(200)
  @ApiOperation({ summary: 'Soportes clínicos de mis órdenes (resultados de laboratorio e imágenes)' })
  @ApiStandardResponse(ClinicalDocumentResponseDto, 200)
  @ApiStandardError()
  async clinical(@CurrentPatient() patient: PatientContext): Promise<ClinicalDocumentResponseDto[]> {
    return this.documentService.listClinical(patient.tenantId, patient.patientId)
  }

  @Get('clinical/:attachmentId/download')
  @ApiProduces('application/octet-stream')
  @ApiOperation({ summary: 'Descargar un soporte clínico' })
  @ApiStandardError()
  async downloadClinical(
    @CurrentPatient() patient: PatientContext,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Res() res: Response
  ): Promise<void> {
    pipeDownload(res, await this.documentService.downloadClinical(attachmentId, patient.tenantId, patient.patientId))
  }

  @Get(':id/download')
  @ApiProduces('application/octet-stream')
  @ApiOperation({ summary: 'Descargar uno de mis documentos' })
  @ApiStandardError()
  async download(@CurrentPatient() patient: PatientContext, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    pipeDownload(res, await this.documentService.download(id, patient.tenantId, patient.patientId, false, true))
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Retirar un documento cargado por mí' })
  @ApiStandardResponse(null, 204)
  @ApiStandardError()
  async remove(@CurrentPatient() patient: PatientContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.documentService.removeOwn(id, patient.tenantId, patient.patientId, patient.userId)
  }
}
