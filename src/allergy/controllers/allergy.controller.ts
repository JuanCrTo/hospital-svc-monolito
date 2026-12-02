import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { RequireCareRelationship } from 'src/care-access/require-care-relationship.decorator'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { AllergyService } from '../services/allergy.service'
import { CreateAllergyRequestDto, MarkAllergyErrorRequestDto, UpdateAllergyRequestDto } from '../dto/request/allergy-request.dto'
import { AllergyQueryRequestDto } from '../dto/request/allergy-query-request.dto'
import { AllergyCheckRequestDto } from '../dto/request/allergy-check-request.dto'
import { AllergyCheckResponseDto, AllergyResponseDto } from '../dto/response/allergy-response.dto'

@ApiTags('Alergias')
@ApiBearerAuth('JWT-auth')
@RequireCareRelationship()
@Controller('patients/:patientId/allergies')
export class AllergyController {
  constructor(private readonly allergyService: AllergyService) {}

  @Get()
  @HttpCode(200)
  @RequirePermission('allergy:read')
  @ApiOperation({ summary: 'Listar alergias e intolerancias del paciente' })
  @ApiStandardResponse(AllergyResponseDto, 200)
  @ApiStandardError()
  async list(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Query() query: AllergyQueryRequestDto
  ): Promise<AllergyResponseDto[]> {
    return this.allergyService.list(ctx.tenantId, patientId, query)
  }

  @Post()
  @HttpCode(201)
  @RequirePermission('allergy:write')
  @ApiOperation({ summary: 'Registrar alergia/intolerancia o "Sin alergias conocidas"' })
  @ApiBody({ type: CreateAllergyRequestDto })
  @ApiStandardResponse(AllergyResponseDto, 201)
  @ApiStandardError()
  async create(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Body() dto: CreateAllergyRequestDto
  ): Promise<AllergyResponseDto> {
    return this.allergyService.create(dto, ctx.tenantId, patientId, ctx.userId)
  }

  @Post('check')
  @HttpCode(200)
  @RequirePermission('allergy:read')
  @ApiOperation({ summary: 'Verificar medicamentos contra las alergias vigentes del paciente' })
  @ApiBody({ type: AllergyCheckRequestDto })
  @ApiStandardResponse(AllergyCheckResponseDto, 200)
  @ApiStandardError()
  async check(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Body() dto: AllergyCheckRequestDto
  ): Promise<AllergyCheckResponseDto> {
    return this.allergyService.check(ctx.tenantId, patientId, dto.medicationIds, ctx.userId)
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('allergy:read')
  @ApiOperation({ summary: 'Detalle de una alergia' })
  @ApiStandardResponse(AllergyResponseDto, 200)
  @ApiStandardError()
  async findOne(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string
  ): Promise<AllergyResponseDto> {
    return this.allergyService.findOne(ctx.tenantId, patientId, id)
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission('allergy:write')
  @ApiOperation({ summary: 'Actualizar estado, verificación, criticidad, reacción o notas' })
  @ApiBody({ type: UpdateAllergyRequestDto })
  @ApiStandardResponse(AllergyResponseDto, 200)
  @ApiStandardError()
  async update(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAllergyRequestDto
  ): Promise<AllergyResponseDto> {
    return this.allergyService.update(id, dto, ctx.tenantId, patientId, ctx.userId)
  }

  @Post(':id/entered-in-error')
  @HttpCode(200)
  @RequirePermission('allergy:write')
  @ApiOperation({ summary: 'Marcar registro como error (anulación lógica, sin borrado)' })
  @ApiBody({ type: MarkAllergyErrorRequestDto })
  @ApiStandardResponse(AllergyResponseDto, 200)
  @ApiStandardError()
  async markEnteredInError(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkAllergyErrorRequestDto
  ): Promise<AllergyResponseDto> {
    return this.allergyService.markEnteredInError(id, dto.reason, ctx.tenantId, patientId, ctx.userId)
  }
}
