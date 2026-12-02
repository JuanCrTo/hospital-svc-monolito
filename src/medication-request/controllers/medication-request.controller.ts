import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { DeliveryDecisionRequestDto, MedicationRequestQueryRequestDto, RenewalDecisionRequestDto } from '../dto/request/medication-request.dto'
import { StaffMedicationRequestResponseDto } from '../dto/response/medication-request-response.dto'
import { MedicationRequestService } from '../services/medication-request.service'

const actor = (c: AuthContext) => ({ tenantId: c.tenantId as string, facilityId: c.facilityId, userId: c.userId })

/** Bandeja del personal: renovaciones (médico, `prescription:write`) y entregas (farmacia, `dispensing:write`). */
@Controller('medication-requests')
@ApiBearerAuth('JWT-auth')
export class MedicationRequestController {
  constructor(private readonly service: MedicationRequestService) {}

  @Get()
  @RequirePermission('prescription:read')
  @ApiOperation({ summary: 'Bandeja de solicitudes de medicamentos de los pacientes (sede activa)' })
  inbox(@CurrentUser() c: AuthContext, @Query() query: MedicationRequestQueryRequestDto): Promise<StaffMedicationRequestResponseDto[]> {
    return this.service.listInbox(actor(c), query)
  }

  @Post(':id/renewal-decision')
  @HttpCode(200)
  @RequirePermission('prescription:write')
  @ApiOperation({ summary: 'Aprobar o rechazar una renovación (aprobar no crea la fórmula: se prescribe por el flujo normal)' })
  renewal(@CurrentUser() c: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RenewalDecisionRequestDto) {
    return this.service.resolve(actor(c), id, 'renewal', dto.decision, dto.reason)
  }

  @Post(':id/delivery-decision')
  @HttpCode(200)
  @RequirePermission('dispensing:write')
  @ApiOperation({ summary: 'Aprobar, rechazar o marcar como entregada una solicitud de entrega' })
  delivery(@CurrentUser() c: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DeliveryDecisionRequestDto) {
    return this.service.resolve(actor(c), id, 'delivery', dto.decision, dto.reason)
  }
}
