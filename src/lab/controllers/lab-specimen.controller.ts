import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { RequireCareRelationship } from 'src/care-access/require-care-relationship.decorator'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import {
  CollectLabSpecimenRequestDto,
  CreateLabSpecimenRequestDto,
  LabSpecimenQueryRequestDto,
  RejectLabSpecimenRequestDto
} from '../dto/request/lab-specimen-request.dto'
import { CaptureLabResultsRequestDto } from '../dto/request/lab-result-request.dto'
import { LabRejectionResponseDto, LabSpecimenResponseDto, LabSpecimenResultResponseDto } from '../dto/response/lab-response.dto'
import { toLabActor } from '../services/lab-context.util'
import { LabResultService } from '../services/lab-result.service'
import { LabSpecimenService } from '../services/lab-specimen.service'

/** Muestras: toma, recepción, procesamiento, rechazo y captura de resultados. */
@ApiTags('Laboratory')
@ApiBearerAuth('JWT-auth')
@Controller('lab/specimens')
export class LabSpecimenController {
  constructor(
    private readonly specimenService: LabSpecimenService,
    private readonly resultService: LabResultService
  ) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('lab:write')
  @ApiOperation({ summary: 'Registrar muestra pendiente de toma para una orden de laboratorio' })
  @ApiBody({ type: CreateLabSpecimenRequestDto })
  @ApiStandardResponse(LabSpecimenResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateLabSpecimenRequestDto): Promise<LabSpecimenResponseDto> {
    return this.specimenService.create(dto, toLabActor(ctx))
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('lab:read')
  @ApiOperation({ summary: 'Listar muestras de la sede' })
  @ApiStandardResponse(LabSpecimenResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query() query: LabSpecimenQueryRequestDto): Promise<LabSpecimenResponseDto[]> {
    return this.specimenService.list(query, toLabActor(ctx))
  }

  @RequireCareRelationship({ resource: 'lab_specimen' })
  @Get(':id')
  @HttpCode(200)
  @RequirePermission('lab:read')
  @ApiOperation({ summary: 'Detalle de muestra' })
  @ApiStandardResponse(LabSpecimenResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<LabSpecimenResponseDto> {
    return this.specimenService.findById(id, toLabActor(ctx))
  }

  @RequireCareRelationship({ resource: 'lab_specimen' })
  @Post(':id/collect')
  @HttpCode(200)
  @RequirePermission('lab:write')
  @ApiOperation({ summary: 'Registrar toma de muestra' })
  @ApiBody({ type: CollectLabSpecimenRequestDto })
  @ApiStandardResponse(LabSpecimenResponseDto, 200)
  @ApiStandardError()
  async collect(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CollectLabSpecimenRequestDto
  ): Promise<LabSpecimenResponseDto> {
    return this.specimenService.collect(id, dto, toLabActor(ctx))
  }

  @RequireCareRelationship({ resource: 'lab_specimen' })
  @Post(':id/receive')
  @HttpCode(200)
  @RequirePermission('lab:write')
  @ApiOperation({ summary: 'Recibir muestra en laboratorio (la orden pasa a in_progress)' })
  @ApiStandardResponse(LabSpecimenResponseDto, 200)
  @ApiStandardError()
  async receive(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<LabSpecimenResponseDto> {
    return this.specimenService.receive(id, toLabActor(ctx))
  }

  @RequireCareRelationship({ resource: 'lab_specimen' })
  @Post(':id/start')
  @HttpCode(200)
  @RequirePermission('lab:write')
  @ApiOperation({ summary: 'Iniciar procesamiento de la muestra' })
  @ApiStandardResponse(LabSpecimenResponseDto, 200)
  @ApiStandardError()
  async start(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<LabSpecimenResponseDto> {
    return this.specimenService.startProcessing(id, toLabActor(ctx))
  }

  @RequireCareRelationship({ resource: 'lab_specimen' })
  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermission('lab:write')
  @ApiOperation({ summary: 'Rechazar muestra (genera nueva toma)' })
  @ApiBody({ type: RejectLabSpecimenRequestDto })
  @ApiStandardResponse(LabRejectionResponseDto, 200)
  @ApiStandardError()
  async reject(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectLabSpecimenRequestDto
  ): Promise<LabRejectionResponseDto> {
    return this.specimenService.reject(id, dto, toLabActor(ctx))
  }

  @RequireCareRelationship({ resource: 'lab_specimen' })
  @Post(':id/results')
  @HttpCode(201)
  @RequirePermission('lab:write')
  @ApiOperation({ summary: 'Capturar resultados preliminares por analito (interpretación automática)' })
  @ApiBody({ type: CaptureLabResultsRequestDto })
  @ApiStandardResponse(LabSpecimenResultResponseDto, 201)
  @ApiStandardError()
  async capture(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CaptureLabResultsRequestDto
  ): Promise<LabSpecimenResultResponseDto[]> {
    return this.resultService.capture(id, dto, toLabActor(ctx))
  }

  @RequireCareRelationship({ resource: 'lab_specimen' })
  @Get(':id/results')
  @HttpCode(200)
  @RequirePermission('lab:read')
  @ApiOperation({ summary: 'Resultados (preliminares y finales) de la muestra' })
  @ApiStandardResponse(LabSpecimenResultResponseDto, 200)
  @ApiStandardError()
  async results(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<LabSpecimenResultResponseDto[]> {
    return this.resultService.listBySpecimen(id, toLabActor(ctx))
  }
}
