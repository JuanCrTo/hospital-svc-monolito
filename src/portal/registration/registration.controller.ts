import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from 'src/decorators/request/current-user.decorator'
import { Public } from 'src/decorators/request/public.decorator'
import { RequirePermission } from 'src/decorators/request/require-permission.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { PORTAL_API_TAG } from '../core/constants/portal.constants'
import { RegistrationService } from './registration.service'
import { SelfRegisterRequestDto } from './dto/request/self-register-request.dto'
import { PortalAccessResponseDto, SelfRegisterResponseDto } from './dto/response/self-register-response.dto'

@ApiTags(PORTAL_API_TAG)
@Controller('portal')
export class RegistrationController {
  constructor(private readonly registrationService: RegistrationService) {}

  @Public()
  @Post('auth/register')
  @HttpCode(201)
  @ApiOperation({ summary: 'Autorregistro del paciente (crea cuenta, membresía y ficha de paciente)' })
  @ApiBody({ type: SelfRegisterRequestDto })
  @ApiStandardResponse(SelfRegisterResponseDto, 201)
  @ApiStandardError()
  async register(@Body() dto: SelfRegisterRequestDto): Promise<SelfRegisterResponseDto> {
    return this.registrationService.selfRegister(dto)
  }

  @ApiBearerAuth('JWT-auth')
  @Post('access/patients/:patientId')
  @HttpCode(200)
  @RequirePermission('patient:write')
  @ApiOperation({ summary: '(Personal) Habilitar el portal a un paciente que ya tiene usuario' })
  @ApiStandardResponse(PortalAccessResponseDto, 200)
  @ApiStandardError()
  async grantAccess(@CurrentUser() ctx: AuthContext, @Param('patientId', ParseUUIDPipe) patientId: string): Promise<PortalAccessResponseDto> {
    return this.registrationService.grantPortalAccess(patientId, ctx.tenantId)
  }
}
