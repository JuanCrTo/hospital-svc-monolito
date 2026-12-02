import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { CoverageAffiliationRequestDto, CreateCopayRuleRequestDto, CreateInsuredInvoiceRequestDto } from '../dto/request/insured-billing-request.dto'
import { InsuredBillingService } from '../services/insured-billing.service'

/** Facturación a pacientes asegurados: cuenta al pagador + copago del paciente, reglas de copago y afiliación. */
@ApiTags('Billing')
@ApiBearerAuth('JWT-auth')
@Controller('billing')
export class InsuredBillingController {
  constructor(private readonly insuredBillingService: InsuredBillingService) {}

  @Post('invoices/insured')
  @HttpCode(201)
  @RequirePermission('billing:write')
  @ApiOperation({
    summary: 'Facturar una atención a un paciente asegurado',
    description:
      'Crea en borrador la cuenta al pagador (precios del convenio, parte del paciente descontada) y la factura del paciente ' +
      'por su copago/cuota moderadora. Exige las autorizaciones que pida el convenio; se consumen al emitir la cuenta.'
  })
  @ApiBody({ type: CreateInsuredInvoiceRequestDto })
  @ApiStandardError()
  createInsured(@CurrentUser() ctx: AuthContext, @Body() dto: CreateInsuredInvoiceRequestDto) {
    return this.insuredBillingService.createInsured(dto, ctx.tenantId, ctx.facilityId, ctx.userId)
  }

  @Patch('coverages/:id/affiliation')
  @HttpCode(200)
  @RequirePermission('payer:write')
  @ApiOperation({ summary: 'Registrar la afiliación de una cobertura (régimen, tipo de afiliado, nivel)' })
  @ApiBody({ type: CoverageAffiliationRequestDto })
  @ApiStandardError()
  affiliation(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CoverageAffiliationRequestDto) {
    return this.insuredBillingService.updateAffiliation(id, dto, ctx.tenantId)
  }

  @Get('copay-rules')
  @HttpCode(200)
  @RequirePermission('billing:read')
  @ApiStandardError()
  copayRules(@CurrentUser() ctx: AuthContext) {
    return this.insuredBillingService.listCopayRules(ctx.tenantId)
  }

  @Post('copay-rules')
  @HttpCode(201)
  @RequirePermission('agreement:write')
  @ApiOperation({ summary: 'Crear regla de copago / cuota moderadora (valores vigentes del año)' })
  @ApiBody({ type: CreateCopayRuleRequestDto })
  @ApiStandardError()
  createCopayRule(@CurrentUser() ctx: AuthContext, @Body() dto: CreateCopayRuleRequestDto) {
    return this.insuredBillingService.createCopayRule(dto, ctx.tenantId, ctx.userId)
  }

  @Post('copay-rules/:id/deactivate')
  @HttpCode(200)
  @RequirePermission('agreement:write')
  @ApiStandardError()
  deactivateCopayRule(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.insuredBillingService.deactivateCopayRule(id, ctx.tenantId)
  }
}
