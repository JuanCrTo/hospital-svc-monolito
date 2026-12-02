import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from '../interfaces/auth-context.interface'
import { RoleTemplateService } from './role-template.service'
import { ApplyRoleTemplatesRequestDto } from './dto/apply-role-templates-request.dto'
import { ApplyRoleTemplatesResponseDto, RoleTemplateResponseDto } from './dto/role-template-response.dto'

@ApiTags('IAM - Plantillas de roles')
@ApiBearerAuth('JWT-auth')
@Controller('iam/role-templates')
export class RoleTemplateController {
  constructor(private readonly roleTemplateService: RoleTemplateService) {}

  @Get()
  @HttpCode(200)
  @RequirePermission('role:read')
  @ApiOperation({ summary: 'Catálogo de roles por cargo y su estado en el hospital' })
  @ApiStandardResponse(RoleTemplateResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentUser() ctx: AuthContext): Promise<RoleTemplateResponseDto[]> {
    return this.roleTemplateService.list(ctx.tenantId)
  }

  @Post('apply')
  @HttpCode(200)
  @RequirePermission('role:write')
  @ApiOperation({ summary: 'Instalar (o resincronizar) roles estándar en el hospital' })
  @ApiBody({ type: ApplyRoleTemplatesRequestDto })
  @ApiStandardResponse(ApplyRoleTemplatesResponseDto, 200)
  @ApiStandardError()
  async apply(@CurrentUser() ctx: AuthContext, @Body() dto: ApplyRoleTemplatesRequestDto): Promise<ApplyRoleTemplatesResponseDto> {
    return this.roleTemplateService.apply(ctx, ctx.tenantId, dto)
  }
}
