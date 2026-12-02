import { Body, Controller, Get, Param, Post, Patch } from '@nestjs/common'
import { RequireCareRelationship } from 'src/care-access/require-care-relationship.decorator'
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { HospitalizationService } from './hospitalization.service'
import { CreateBedRequestDto } from './dto/request/create-bed-request.dto'
import { UpdateBedStatusRequestDto } from './dto/request/update-bed-status-request.dto'
import { TransferBedRequestDto } from './dto/request/transfer-bed-request.dto'
import { CreateNursingNoteAmendmentRequestDto } from './dto/request/create-nursing-note-amendment-request.dto'
import { CreateNursingNoteRequestDto } from './dto/request/create-nursing-note-request.dto'
import { AdmitPatientRequestDto } from './dto/request/admit-patient-request.dto'
@Controller('hospitalization')
@ApiBearerAuth('JWT-auth')
export class HospitalizationController {
  constructor(private readonly service: HospitalizationService) {}
  @Post('beds') @RequirePermission('bed:write') @ApiOperation({ summary: 'Crear cama' }) createBed(
    @CurrentUser() c: AuthContext,
    @Body() dto: CreateBedRequestDto
  ) {
    return this.service.createBed(dto, c.tenantId, c.facilityId)
  }
  @Get('beds') @RequirePermission('bed:read') listBeds(@CurrentUser() c: AuthContext) {
    return this.service.listBeds(c.tenantId, c.facilityId)
  }
  @Patch('beds/:id/status')
  @RequirePermission('bed:write')
  @ApiOperation({ summary: 'Cambiar estado de cama (aseo terminado, mantenimiento, aislamiento)' })
  setBedStatus(@CurrentUser() c: AuthContext, @Param('id') id: string, @Body() dto: UpdateBedStatusRequestDto) {
    return this.service.setBedStatus(id, dto, c.tenantId, c.facilityId, c.userId)
  }
  @Get('beds/:id/history') @RequirePermission('bed:read') @ApiOperation({ summary: 'Historial de estados de una cama' }) bedHistory(
    @CurrentUser() c: AuthContext,
    @Param('id') id: string
  ) {
    return this.service.bedHistory(id, c.tenantId, c.facilityId)
  }
  @Get('admissions')
  @RequirePermission('admission:read')
  @ApiOperation({ summary: 'Censo de ingresos activos de la sede (paciente y cama actual)' })
  listAdmissions(@CurrentUser() c: AuthContext) {
    return this.service.listActiveAdmissions(c.tenantId, c.facilityId)
  }
  @Post('admissions') @RequirePermission('admission:write') admit(@CurrentUser() c: AuthContext, @Body() dto: AdmitPatientRequestDto) {
    return this.service.admit(dto, c.tenantId, c.facilityId, c.userId)
  }
  @RequireCareRelationship({ resource: 'admission' })
  @Post('admissions/:id/transfer')
  @RequirePermission('admission:write')
  transfer(@CurrentUser() c: AuthContext, @Param('id') id: string, @Body() dto: TransferBedRequestDto) {
    return this.service.transfer(id, dto, c.tenantId, c.facilityId, c.userId)
  }
  @RequireCareRelationship({ resource: 'admission' })
  @Post('admissions/:id/nursing-notes')
  @RequirePermission('nursing:write')
  addNote(@CurrentUser() c: AuthContext, @Param('id') id: string, @Body() dto: CreateNursingNoteRequestDto) {
    return this.service.addNursingNote(id, dto, c.tenantId, c.facilityId, c.userId)
  }
  @RequireCareRelationship({ resource: 'nursing_note' })
  @Post('nursing-notes/:id/amendments')
  @RequirePermission('nursing:write')
  amendNote(@CurrentUser() c: AuthContext, @Param('id') id: string, @Body() dto: CreateNursingNoteAmendmentRequestDto) {
    return this.service.amendNursingNote(id, dto, c.tenantId, c.facilityId, c.userId)
  }
  @RequireCareRelationship({ resource: 'admission' })
  @Get('admissions/:id/nursing-notes')
  @RequirePermission('nursing:read')
  notes(@CurrentUser() c: AuthContext, @Param('id') id: string) {
    return this.service.listNursingNotes(id, c.tenantId, c.facilityId)
  }
  @RequireCareRelationship({ resource: 'admission' })
  @Patch('admissions/:id/discharge')
  @RequirePermission('admission:write')
  discharge(@CurrentUser() c: AuthContext, @Param('id') id: string) {
    return this.service.discharge(id, c.tenantId, c.facilityId, c.userId)
  }
}
