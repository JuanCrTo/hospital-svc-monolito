import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger'
import { AuthenticatedOnly } from 'src/decorators/request/authenticated-only.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CreateTenantRequestDto, UpdateTenantRequestDto } from './dto/request/create-tenant-request.dto'
import { TenantResponseDto } from './dto/response/tenant-response.dto'
import { CreateTenantResponseDto } from './dto/response/create-tenant-response.dto'
import { GrantTenantAdminRequestDto } from './dto/request/grant-tenant-admin-request.dto'
import { TenantAdminResponseDto } from './dto/response/tenant-admin-response.dto'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { AuthContext } from './interfaces/auth-context.interface'
import { InvitationEmailStatusDto } from './dto/response/invitation-email-status.dto'
import { IamService } from './iam.service'
import { PlatformAdminGuard } from './platform-admin.guard'

@ApiBearerAuth('JWT-auth')
@AuthenticatedOnly()
@UseGuards(PlatformAdminGuard)
@Controller('platform/tenants')
export class PlatformController {
  constructor(private readonly iamService: IamService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'List all tenants (platform administrator)' })
  @ApiStandardResponse(TenantResponseDto, 200)
  @ApiStandardError()
  listTenants(): Promise<TenantResponseDto[]> {
    return this.iamService.listTenants()
  }

  @Get(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Get a tenant by id (platform administrator)' })
  @ApiStandardResponse(TenantResponseDto, 200)
  @ApiStandardError()
  getTenant(@Param('id') id: string): Promise<TenantResponseDto> {
    return this.iamService.getTenantById(id)
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Create a tenant and optional initial facility' })
  @ApiStandardResponse(CreateTenantResponseDto, 201)
  @ApiStandardError()
  createTenant(@CurrentUser() ctx: AuthContext, @Body() dto: CreateTenantRequestDto): Promise<CreateTenantResponseDto> {
    return this.iamService.createTenant(dto, ctx.userId)
  }

  @Patch(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Update a tenant (platform administrator)' })
  @ApiStandardResponse(TenantResponseDto, 200)
  @ApiStandardError()
  updateTenant(@Param('id') id: string, @Body() dto: UpdateTenantRequestDto): Promise<TenantResponseDto> {
    return this.iamService.updateTenant(id, dto)
  }

  @Get(':id/invitations/:invitationId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Estado del correo de una invitación de un hospital (pending, sent o failed con su motivo)' })
  @ApiStandardResponse(InvitationEmailStatusDto, 200)
  @ApiStandardError()
  invitationStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string
  ): Promise<InvitationEmailStatusDto> {
    return this.iamService.getTenantInvitationEmailStatus(id, invitationId)
  }

  @Post(':id/admins')
  @HttpCode(200)
  @ApiOperation({ summary: 'Assign the tenant_admin role; invites by email when the person has no account yet (also re-syncs new permissions)' })
  @ApiStandardResponse(TenantAdminResponseDto, 200)
  @ApiStandardError()
  grantAdmin(
    @CurrentUser() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GrantTenantAdminRequestDto
  ): Promise<TenantAdminResponseDto> {
    return this.iamService.grantTenantAdmin(id, dto.email, ctx.userId)
  }
}
