import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { RequireCareRelationship } from 'src/care-access/require-care-relationship.decorator'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { LabWorklistQueryRequestDto, ValidateLabResultRequestDto } from '../dto/request/lab-result-request.dto'
import { LabSpecimenResultResponseDto, LabWorklistItemResponseDto } from '../dto/response/lab-response.dto'
import { toLabActor } from '../services/lab-context.util'
import { LabResultService } from '../services/lab-result.service'

/** Lista de trabajo y validación de resultados. */
@ApiTags('Laboratory')
@ApiBearerAuth('JWT-auth')
@Controller('lab')
export class LabResultController {
  constructor(private readonly resultService: LabResultService) {}

  @Get('worklist')
  @HttpCode(200)
  @RequirePermission('lab:read')
  @ApiOperation({ summary: 'Lista de trabajo: muestras recibidas/en proceso por prioridad y antigüedad' })
  @ApiStandardResponse(LabWorklistItemResponseDto, 200)
  @ApiStandardError()
  async worklist(@CurrentUser() ctx: AuthContext, @Query() query: LabWorklistQueryRequestDto): Promise<LabWorklistItemResponseDto[]> {
    return this.resultService.worklist(query.section, toLabActor(ctx))
  }

  @Get('results/pending-validation')
  @HttpCode(200)
  @RequirePermission('lab:validate')
  @ApiOperation({ summary: 'Resultados preliminares pendientes de validación' })
  @ApiStandardResponse(LabSpecimenResultResponseDto, 200)
  @ApiStandardError()
  async pending(@CurrentUser() ctx: AuthContext): Promise<LabSpecimenResultResponseDto[]> {
    return this.resultService.pendingValidation(toLabActor(ctx))
  }

  @RequireCareRelationship({ resource: 'lab_result' })
  @Post('results/:id/validate')
  @HttpCode(200)
  @RequirePermission('lab:validate')
  @ApiOperation({ summary: 'Validar resultado preliminar (emite versión final; quien capturó no puede validar)' })
  @ApiBody({ type: ValidateLabResultRequestDto })
  @ApiStandardResponse(LabSpecimenResultResponseDto, 200)
  @ApiStandardError()
  async validate(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ValidateLabResultRequestDto
  ): Promise<LabSpecimenResultResponseDto> {
    return this.resultService.validate(id, dto, toLabActor(ctx))
  }
}
