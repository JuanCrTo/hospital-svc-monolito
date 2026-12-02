import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common'
import { ApiBody, ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from '../core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from '../core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from '../core/interfaces/patient-context.interface'
import { ProfileService } from './profile.service'
import { AddMyContactRequestDto, ChangeMyPasswordRequestDto, UpdateMyProfileRequestDto } from './dto/request/update-my-profile-request.dto'
import { PortalContactResponseDto, PortalProfileResponseDto } from './dto/response/portal-profile-response.dto'

@PatientPortalEndpoint()
@Controller('portal/me')
export class ProfileController {
  constructor(private readonly profileService: ProfileService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Mi perfil (datos personales, contactos y coberturas)' })
  @ApiStandardResponse(PortalProfileResponseDto, 200)
  @ApiStandardError()
  async me(@CurrentPatient() patient: PatientContext): Promise<PortalProfileResponseDto> {
    return this.profileService.getProfile(patient)
  }

  @Patch()
  @HttpCode(200)
  @ApiOperation({ summary: 'Actualizar mi dirección' })
  @ApiBody({ type: UpdateMyProfileRequestDto })
  @ApiStandardResponse(PortalProfileResponseDto, 200)
  @ApiStandardError()
  async update(@CurrentPatient() patient: PatientContext, @Body() dto: UpdateMyProfileRequestDto): Promise<PortalProfileResponseDto> {
    return this.profileService.updateProfile(patient, dto)
  }

  @Post('contacts')
  @HttpCode(201)
  @ApiOperation({ summary: 'Agregar teléfono, correo o dirección de contacto' })
  @ApiBody({ type: AddMyContactRequestDto })
  @ApiStandardResponse(PortalContactResponseDto, 201)
  @ApiStandardError()
  async addContact(@CurrentPatient() patient: PatientContext, @Body() dto: AddMyContactRequestDto): Promise<PortalContactResponseDto> {
    return this.profileService.addContact(patient, dto)
  }

  @Delete('contacts/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Eliminar un dato de contacto' })
  @ApiStandardResponse(null, 204)
  @ApiStandardError()
  async removeContact(@CurrentPatient() patient: PatientContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.profileService.removeContact(patient, id)
  }

  @Patch('password')
  @HttpCode(204)
  @ApiOperation({ summary: 'Cambiar mi contraseña (cierra las demás sesiones)' })
  @ApiBody({ type: ChangeMyPasswordRequestDto })
  @ApiStandardResponse(null, 204)
  @ApiStandardError()
  async changePassword(@CurrentPatient() patient: PatientContext, @Body() dto: ChangeMyPasswordRequestDto): Promise<void> {
    await this.profileService.changePassword(patient, dto)
  }
}
