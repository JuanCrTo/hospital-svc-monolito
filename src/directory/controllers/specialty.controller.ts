import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { SpecialtyService } from '../services/specialty.service'
import { CreateSpecialtyRequestDto } from '../dto/request/create-specialty-request.dto'
import { UpdateSpecialtyRequestDto } from '../dto/request/update-specialty-request.dto'
import { SpecialtyResponseDto } from '../dto/response/specialty-response.dto'

@ApiTags('Directorio - Especialidades')
@ApiBearerAuth('JWT-auth')
@Controller('directory/specialties')
export class SpecialtyController {
  constructor(private readonly specialtyService: SpecialtyService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('specialty:write')
  @ApiOperation({ summary: 'Crear especialidad' })
  @ApiBody({ type: CreateSpecialtyRequestDto })
  @ApiStandardResponse(SpecialtyResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateSpecialtyRequestDto): Promise<SpecialtyResponseDto> {
    return this.specialtyService.create(dto, ctx.tenantId)
  }

  @Get()
  @HttpCode(200)
  @RequirePermission('specialty:read')
  @ApiOperation({ summary: 'Listar especialidades del tenant' })
  @ApiQuery({ name: 'includeInactive', required: false, type: Boolean })
  @ApiStandardResponse(SpecialtyResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext, @Query('includeInactive') includeInactive?: string): Promise<SpecialtyResponseDto[]> {
    return this.specialtyService.list(ctx.tenantId, includeInactive === 'true')
  }

  @Get(':id')
  @HttpCode(200)
  @RequirePermission('specialty:read')
  @ApiOperation({ summary: 'Obtener especialidad' })
  @ApiStandardResponse(SpecialtyResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<SpecialtyResponseDto> {
    return this.specialtyService.findById(id, ctx.tenantId)
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission('specialty:write')
  @ApiOperation({ summary: 'Actualizar especialidad' })
  @ApiBody({ type: UpdateSpecialtyRequestDto })
  @ApiStandardResponse(SpecialtyResponseDto, 200)
  @ApiStandardError()
  async update(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSpecialtyRequestDto
  ): Promise<SpecialtyResponseDto> {
    return this.specialtyService.update(id, dto, ctx.tenantId)
  }
}
