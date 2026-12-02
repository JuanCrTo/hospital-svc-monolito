import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Query } from '@nestjs/common'
import { RequireCareRelationship } from 'src/care-access/require-care-relationship.decorator'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { FOLLOW_UP_PERMISSION_READ } from '../constants/follow-up.constants'
import { PatientTimelineService } from '../services/patient-timeline.service'
import { TimelineQueryRequestDto } from '../dto/request/timeline-query-request.dto'
import { PatientTimelineResponseDto } from '../dto/response/timeline-response.dto'
import { toFollowUpActor } from './actor.util'

/** Línea de tiempo clínica del paciente (solo lectura, auditada). */
@ApiTags('Patient Follow-up')
@ApiBearerAuth('JWT-auth')
@RequireCareRelationship()
@Controller('patients/:patientId/timeline')
export class PatientTimelineController {
  constructor(private readonly timelineService: PatientTimelineService) {}

  @Get()
  @HttpCode(200)
  @RequirePermission(FOLLOW_UP_PERMISSION_READ)
  @ApiOperation({
    summary: 'Línea de tiempo del paciente',
    description:
      'Agrega citas, encuentros, notas, diagnósticos, signos vitales, órdenes, resultados, prescripciones, admisiones y planes/tareas de seguimiento. ' +
      'Expone contenido clínico: se recomienda asignar followup:read solo a roles que ya tengan clinical:read.'
  })
  @ApiStandardResponse(PatientTimelineResponseDto, 200)
  @ApiStandardError()
  async getTimeline(
    @CurrentUser() ctx: AuthContext,
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Query() query: TimelineQueryRequestDto
  ): Promise<PatientTimelineResponseDto> {
    return this.timelineService.getTimeline(patientId, query, toFollowUpActor(ctx))
  }
}
