import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Query } from '@nestjs/common'
import { ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { SpecialtyService } from '../services/specialty.service'
import { ProviderDirectoryService } from '../services/provider-directory.service'
import { ProviderAvailabilityService } from '../services/provider-availability.service'
import { ProviderDirectoryQueryRequestDto } from '../dto/request/provider-directory-query-request.dto'
import { ProviderAvailabilityQueryRequestDto } from '../dto/request/provider-availability-query-request.dto'
import { SpecialtyResponseDto } from '../dto/response/specialty-response.dto'
import { ProviderProfileResponseDto } from '../dto/response/provider-profile-response.dto'
import { ProviderAvailabilityResponseDto } from '../dto/response/available-slot-response.dto'

@PatientPortalEndpoint()
@Controller('portal/directory')
export class DirectoryPortalController {
  constructor(
    private readonly specialtyService: SpecialtyService,
    private readonly providerDirectoryService: ProviderDirectoryService,
    private readonly availabilityService: ProviderAvailabilityService
  ) {}

  @Get('specialties')
  @HttpCode(200)
  @ApiOperation({ summary: 'Especialidades disponibles' })
  @ApiStandardResponse(SpecialtyResponseDto, 200)
  @ApiStandardError()
  async specialties(@CurrentPatient() patient: PatientContext): Promise<SpecialtyResponseDto[]> {
    return this.specialtyService.list(patient.tenantId)
  }

  @Get('providers')
  @HttpCode(200)
  @ApiOperation({ summary: 'Directorio de médicos (filtrable por especialidad, sede y nombre)' })
  @ApiStandardResponse(ProviderProfileResponseDto, 200)
  @ApiStandardError()
  async providers(
    @CurrentPatient() patient: PatientContext,
    @Query() query: ProviderDirectoryQueryRequestDto
  ): Promise<ProviderProfileResponseDto[]> {
    return this.providerDirectoryService.list(patient.tenantId, query)
  }

  @Get('providers/:id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Perfil de un médico' })
  @ApiStandardResponse(ProviderProfileResponseDto, 200)
  @ApiStandardError()
  async provider(@CurrentPatient() patient: PatientContext, @Param('id', ParseUUIDPipe) id: string): Promise<ProviderProfileResponseDto> {
    return this.providerDirectoryService.findById(id, patient.tenantId)
  }

  @Get('providers/:id/availability')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cupos disponibles para agendar con el médico' })
  @ApiStandardResponse(ProviderAvailabilityResponseDto, 200)
  @ApiStandardError()
  async availability(
    @CurrentPatient() patient: PatientContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ProviderAvailabilityQueryRequestDto
  ): Promise<ProviderAvailabilityResponseDto> {
    const profile = await this.providerDirectoryService.getBookableProfile(id, patient.tenantId)
    const window = this.availabilityService.resolveWindow(query.from, query.to)
    return this.availabilityService.findAvailableSlots({
      tenantId: patient.tenantId,
      providerUserId: profile.userId,
      facilityId: query.facilityId,
      ...window
    })
  }
}
