import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common'
import { RequireCareRelationship } from 'src/care-access/require-care-relationship.decorator'
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { PharmacyService } from './pharmacy.service'
import { InventoryService } from './inventory.service'
import { CreateLotRequestDto } from './dto/request/create-lot-request.dto'
import { DecideAdjustmentRequestDto } from './dto/request/decide-adjustment-request.dto'
import { CreateMedicationRequestDto } from './dto/request/create-medication-request.dto'
import { CreateStockMovementRequestDto } from './dto/request/create-stock-movement-request.dto'
import { CreatePrescriptionRequestDto } from './dto/request/create-prescription-request.dto'
import { UpdateMedicationStatusRequestDto } from './dto/request/update-medication-status-request.dto'
import { UpdateMedicationDosingRequestDto } from './dto/request/update-medication-dosing-request.dto'
import { CancelPrescriptionRequestDto } from './dto/request/cancel-prescription-request.dto'
import { ReturnPrescriptionRequestDto } from './dto/request/return-prescription-request.dto'
@Controller('pharmacy')
@ApiBearerAuth('JWT-auth')
export class PharmacyController {
  constructor(
    private readonly service: PharmacyService,
    private readonly inventoryService: InventoryService
  ) {}
  @Post('medications') @RequirePermission('medication:write') @ApiOperation({ summary: 'Crear medicamento' }) create(
    @CurrentUser() c: AuthContext,
    @Body() dto: CreateMedicationRequestDto
  ) {
    return this.service.createMedication(dto, c.tenantId, c.userId)
  }
  @Get('medications') @RequirePermission('medication:read') list(@CurrentUser() c: AuthContext) {
    return this.service.listMedications(c.tenantId)
  }
  @Patch('medications/:id/status') @RequirePermission('medication:write') status(
    @CurrentUser() c: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateMedicationStatusRequestDto
  ) {
    return this.service.updateStatus(id, dto, c.tenantId)
  }
  @Patch('medications/:id/dosing')
  @RequirePermission('medication:write')
  @ApiOperation({ summary: 'Configurar unidad de dosis y dosis máxima diaria del medicamento' })
  dosing(@CurrentUser() c: AuthContext, @Param('id') id: string, @Body() dto: UpdateMedicationDosingRequestDto) {
    return this.service.updateDosing(id, dto, c.tenantId)
  }
  @Get('inventory') @RequirePermission('inventory:read') inventory(@CurrentUser() c: AuthContext) {
    return this.service.listInventory(c.tenantId, c.facilityId)
  }
  @Post('prescriptions')
  @RequirePermission('prescription:write')
  @ApiOperation({ summary: 'Crear prescripción clínica' })
  prescription(@CurrentUser() c: AuthContext, @Body() dto: CreatePrescriptionRequestDto) {
    return this.service.createPrescription(dto, c.tenantId, c.facilityId, c.userId)
  }

  @Get('prescriptions')
  @RequirePermission('prescription:read')
  prescriptions(@CurrentUser() c: AuthContext) {
    return this.service.listPrescriptions(c.tenantId, c.facilityId)
  }

  @RequireCareRelationship({ resource: 'prescription' })
  @Post('prescriptions/:id/dispense')
  @RequirePermission('dispensing:write')
  dispense(@CurrentUser() c: AuthContext, @Param('id') id: string) {
    return this.service.dispense(id, c.tenantId, c.facilityId, c.userId)
  }

  @Post('prescriptions/:id/returns')
  @RequirePermission('dispensing:write')
  @ApiOperation({ summary: 'Devolución del paciente: reingresa lo dispensado al mismo lote, a su costo' })
  returnDispensed(@CurrentUser() c: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReturnPrescriptionRequestDto) {
    return this.service.returnDispensed(id, dto, c.tenantId, c.facilityId, c.userId)
  }

  @RequireCareRelationship({ resource: 'prescription' })
  @Post('prescriptions/:id/cancel')
  @RequirePermission('prescription:write')
  @ApiOperation({ summary: 'Anular una prescripción no dispensada (con motivo)' })
  cancel(@CurrentUser() c: AuthContext, @Param('id') id: string, @Body() dto: CancelPrescriptionRequestDto) {
    return this.service.cancelPrescription(id, dto.reason, c.tenantId, c.facilityId, c.userId)
  }

  @Post('inventory/lots')
  @RequirePermission('inventory:write')
  @ApiOperation({ summary: 'Entrada de mercancía: crea el lote (o suma al mismo lote/vencimiento)' })
  createLot(@CurrentUser() c: AuthContext, @Body() dto: CreateLotRequestDto) {
    return this.inventoryService.createLot(dto, c.tenantId, c.facilityId, c.userId)
  }

  @Post('inventory/movements')
  @RequirePermission('inventory:write')
  @ApiOperation({ summary: 'Entrada o ajuste sobre un lote existente; bajas grandes quedan pendientes de aprobación' })
  movement(@CurrentUser() c: AuthContext, @Body() dto: CreateStockMovementRequestDto) {
    return this.inventoryService.recordMovement(dto, c.tenantId, c.facilityId, c.userId)
  }

  @Get('inventory/adjustments')
  @RequirePermission('inventory:read')
  adjustments(@CurrentUser() c: AuthContext, @Query('status') status?: string) {
    return this.inventoryService.listAdjustmentRequests(c.tenantId, c.facilityId, status)
  }

  @Post('inventory/adjustments/:id/decision')
  @RequirePermission('inventory:approve')
  @ApiOperation({ summary: 'Aprobar o rechazar una baja solicitada por otra persona' })
  decide(@CurrentUser() c: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideAdjustmentRequestDto) {
    return this.inventoryService.decideAdjustment(id, dto, c.tenantId, c.facilityId, c.userId)
  }

  @Get('inventory/valuation')
  @RequirePermission('inventory:read')
  @ApiOperation({ summary: 'Valorización del inventario de la sede (existencias × costo promedio)' })
  valuation(@CurrentUser() c: AuthContext) {
    return this.inventoryService.valuation(c.tenantId, c.facilityId)
  }

  @Get('inventory/lots/:id/kardex')
  @RequirePermission('inventory:read')
  @ApiOperation({ summary: 'Kardex del lote: movimientos con costo y saldo' })
  kardex(@CurrentUser() c: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventoryService.kardex(id, c.tenantId, c.facilityId)
  }

  @Get('inventory/reconciliation')
  @RequirePermission('inventory:read')
  @ApiOperation({ summary: 'Lotes cuyo saldo no coincide con sus movimientos (debe estar vacío)' })
  reconciliation(@CurrentUser() c: AuthContext) {
    return this.inventoryService.reconciliation(c.tenantId, c.facilityId)
  }
}
