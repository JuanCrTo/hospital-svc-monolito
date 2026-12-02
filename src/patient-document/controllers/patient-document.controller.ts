import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  SetMetadata,
  UploadedFile,
  UseInterceptors
} from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, IsNull, Repository } from 'typeorm'
import { CareAccessService } from 'src/care-access/care-access.service'
import { CARE_RELATIONSHIP_PARAM_KEY } from 'src/care-access/care-access.constants'
import { RequireCareRelationship } from 'src/care-access/require-care-relationship.decorator'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger'
import { Response } from 'express'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { UploadedFileLike } from 'src/common/storage/interfaces/file-storage.interface'
import { pipeDownload } from 'src/common/storage/utils/file.util'
import { PatientDocumentService } from '../patient-document.service'
import {
  BILLING_SUPPORT_CATEGORIES,
  BILLING_SUPPORT_PERMISSIONS,
  BillingSupportCategory,
  PATIENT_DOCUMENT_UPLOAD_LIMIT_BYTES
} from '../constants/patient-document.constants'
import {
  BillingSupportQueryRequestDto,
  UploadBillingSupportMultipartDto,
  UploadBillingSupportRequestDto
} from '../dto/request/billing-support-request.dto'
import { PatientDocument } from '../model/patient-document.entity'
import { UploadPatientDocumentMultipartDto, UploadPatientDocumentRequestDto } from '../dto/request/upload-patient-document-request.dto'
import { PatientDocumentQueryRequestDto } from '../dto/request/patient-document-query-request.dto'
import { VoidPatientDocumentRequestDto } from '../dto/request/void-patient-document-request.dto'
import { PatientDocumentResponseDto } from '../dto/response/patient-document-response.dto'

/**
 * Los soportes de facturación los gestiona personal administrativo sin relación de atención con el paciente: la ruta
 * anula la exigencia de relación (el acceso queda acotado al recurso referenciado y al permiso del módulo).
 */
const SkipCareRelationship = () => SetMetadata(CARE_RELATIONSHIP_PARAM_KEY, null)

/** Gestión documental del paciente por parte del personal. */
@ApiTags('Documentos del paciente')
@ApiBearerAuth('JWT-auth')
@RequireCareRelationship()
@Controller('patients/:patientId/documents')
export class PatientDocumentController {
  constructor(
    private readonly documentService: PatientDocumentService,
    private readonly careAccessService: CareAccessService,
    @InjectRepository(PatientDocument)
    private readonly documentRepository: Repository<PatientDocument>
  ) {}

  @Get('billing-supports')
  @HttpCode(200)
  @SkipCareRelationship()
  @RequirePermission('document:read')
  @ApiOperation({
    summary: 'Soportes de facturación de una factura, glosa o autorización (no visibles en el portal)',
    description:
      'Exige exactamente una referencia. Solo devuelve las categorías cuyo permiso de módulo (billing/claims/authorization :read) tiene el usuario.'
  })
  @ApiStandardResponse(PatientDocumentResponseDto, 200)
  @ApiStandardError()
  async listBillingSupports(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Query() query: BillingSupportQueryRequestDto
  ): Promise<PatientDocumentResponseDto[]> {
    const references = [query.invoiceId, query.glosaId, query.serviceAuthorizationId].filter(Boolean)
    if (references.length !== 1) throw new BadRequestException('Exactly one of invoiceId, glosaId or serviceAuthorizationId is required')
    const allowedCategories = await this.allowedSupportCategories(ctx, 'read')
    if (allowedCategories.length === 0) throw new ForbiddenException('Insufficient permissions')
    return this.documentService.list(ctx.tenantId!, patientId, query, { billingSupports: true, allowedCategories })
  }

  @Post('billing-supports')
  @HttpCode(201)
  @SkipCareRelationship()
  @RequirePermission('document:read')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: PATIENT_DOCUMENT_UPLOAD_LIMIT_BYTES } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: UploadBillingSupportMultipartDto })
  @ApiOperation({
    summary: 'Adjuntar soporte de facturación (factura, respuesta a glosa o autorización de la aseguradora)',
    description: 'Exige además billing:write (invoice_support), claims:respond (claim_response) o authorization:write (authorization_support).'
  })
  @ApiStandardResponse(PatientDocumentResponseDto, 201)
  @ApiStandardError()
  async uploadBillingSupport(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Body() dto: UploadBillingSupportRequestDto,
    @UploadedFile() file: UploadedFileLike
  ): Promise<PatientDocumentResponseDto> {
    await this.assertSupportPermission(ctx, dto.category, 'write')
    return this.documentService.upload({ ...dto, tenantId: ctx.tenantId!, patientId, uploadedBy: ctx.userId, source: 'staff' }, file)
  }

  @Post('billing-supports/:id/void')
  @HttpCode(HttpStatus.NO_CONTENT)
  @SkipCareRelationship()
  @RequirePermission('document:read')
  @ApiOperation({ summary: 'Anular un soporte de facturación cargado por error (exige el permiso de escritura del módulo)' })
  @ApiStandardError()
  async voidBillingSupport(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidPatientDocumentRequestDto
  ): Promise<void> {
    await this.assertSupportPermission(ctx, await this.supportCategory(ctx.tenantId!, patientId, id), 'write')
    await this.documentService.voidByStaff(id, ctx.tenantId!, patientId, ctx.userId, dto.reason, true)
  }

  @Get('billing-supports/:id/download')
  @SkipCareRelationship()
  @RequirePermission('document:read')
  @ApiProduces('application/octet-stream')
  @ApiOperation({ summary: 'Descargar soporte de facturación (exige el permiso de lectura del módulo)' })
  @ApiStandardError()
  async downloadBillingSupport(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response
  ): Promise<void> {
    await this.assertSupportPermission(ctx, await this.supportCategory(ctx.tenantId!, patientId, id), 'read')
    pipeDownload(res, await this.documentService.download(id, ctx.tenantId!, patientId, true))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('document:read')
  @ApiOperation({ summary: 'Documentos del paciente' })
  @ApiStandardResponse(PatientDocumentResponseDto, 200)
  @ApiStandardError()
  async list(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Query() query: PatientDocumentQueryRequestDto
  ): Promise<PatientDocumentResponseDto[]> {
    return this.documentService.list(ctx.tenantId, patientId, query)
  }

  @Post()
  @HttpCode(201)
  @RequirePermission('document:write')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: PATIENT_DOCUMENT_UPLOAD_LIMIT_BYTES } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: UploadPatientDocumentMultipartDto })
  @ApiOperation({ summary: 'Cargar documento al expediente del paciente (visible en el portal)' })
  @ApiStandardResponse(PatientDocumentResponseDto, 201)
  @ApiStandardError()
  async upload(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Body() dto: UploadPatientDocumentRequestDto,
    @UploadedFile() file: UploadedFileLike
  ): Promise<PatientDocumentResponseDto> {
    return this.documentService.upload({ ...dto, tenantId: ctx.tenantId, patientId, uploadedBy: ctx.userId, source: 'staff' }, file)
  }

  @Post(':id/void')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('document:void')
  @ApiOperation({ summary: 'Anular un documento cargado por error (borrado lógico con motivo; el archivo se conserva)' })
  @ApiStandardError()
  async void(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidPatientDocumentRequestDto
  ): Promise<void> {
    await this.documentService.voidByStaff(id, ctx.tenantId, patientId, ctx.userId, dto.reason)
  }

  @Get(':id/download')
  @RequirePermission('document:read')
  @ApiProduces('application/octet-stream')
  @ApiOperation({ summary: 'Descargar documento del paciente' })
  @ApiStandardError()
  async download(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response
  ): Promise<void> {
    pipeDownload(res, await this.documentService.download(id, ctx.tenantId, patientId))
  }

  private async allowedSupportCategories(ctx: AuthContext, mode: 'read' | 'write'): Promise<BillingSupportCategory[]> {
    const allowed: BillingSupportCategory[] = []
    for (const category of BILLING_SUPPORT_CATEGORIES) {
      if (await this.careAccessService.hasPermission(ctx, BILLING_SUPPORT_PERMISSIONS[category][mode])) allowed.push(category)
    }
    return allowed
  }

  private async assertSupportPermission(ctx: AuthContext, category: BillingSupportCategory, mode: 'read' | 'write'): Promise<void> {
    const permission = BILLING_SUPPORT_PERMISSIONS[category][mode]
    if (!(await this.careAccessService.hasPermission(ctx, permission))) {
      throw new ForbiddenException(`This billing support requires ${permission}`)
    }
  }

  /** Categoría de un soporte vigente del paciente (404 si no existe o no es un soporte de facturación). */
  private async supportCategory(tenantId: string, patientId: string, id: string): Promise<BillingSupportCategory> {
    const document = await this.documentRepository.findOne({
      where: { id, tenantId, patientId, deletedAt: IsNull(), category: In([...BILLING_SUPPORT_CATEGORIES]) },
      select: { id: true, category: true }
    })
    if (!document) throw new NotFoundException('Document not found')
    return document.category as BillingSupportCategory
  }
}
