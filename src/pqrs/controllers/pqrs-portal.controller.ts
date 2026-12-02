import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBody, ApiOperation } from '@nestjs/swagger'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { CurrentPatient } from 'src/portal/core/decorators/current-patient.decorator'
import { PatientPortalEndpoint } from 'src/portal/core/decorators/patient-portal-endpoint.decorator'
import { PatientContext } from 'src/portal/core/interfaces/patient-context.interface'
import { PqrsService } from '../pqrs.service'
import { PqrsActor } from '../interfaces/pqrs.interface'
import { CreatePqrsRequestDto } from '../dto/request/create-pqrs-request.dto'
import { PqrsQueryRequestDto } from '../dto/request/pqrs-query-request.dto'
import { AddPqrsMessageRequestDto, RatePqrsRequestDto, WithdrawPqrsRequestDto } from '../dto/request/pqrs-action-request.dto'
import { PqrsResponseDto } from '../dto/response/pqrs-response.dto'

@PatientPortalEndpoint()
@Controller('portal/pqrs')
export class PqrsPortalController {
  constructor(private readonly pqrsService: PqrsService) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Radicar una PQRS' })
  @ApiBody({ type: CreatePqrsRequestDto })
  @ApiStandardResponse(PqrsResponseDto, 201)
  @ApiStandardError()
  async create(@CurrentPatient() patient: PatientContext, @Body() dto: CreatePqrsRequestDto): Promise<PqrsResponseDto> {
    return this.pqrsService.file({
      ...dto,
      tenantId: patient.tenantId,
      patientId: patient.patientId,
      createdBy: patient.userId,
      channel: 'portal'
    })
  }

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Mis PQRS' })
  @ApiStandardResponse(PqrsResponseDto, 200)
  @ApiStandardError()
  async list(@CurrentPatient() patient: PatientContext, @Query() query: PqrsQueryRequestDto): Promise<PqrsResponseDto[]> {
    return this.pqrsService.list(patient.tenantId, { ...query, patientId: patient.patientId })
  }

  @Get(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Detalle y seguimiento de mi PQRS' })
  @ApiStandardResponse(PqrsResponseDto, 200)
  @ApiStandardError()
  async findById(@CurrentPatient() patient: PatientContext, @Param('id', ParseUUIDPipe) id: string): Promise<PqrsResponseDto> {
    return this.pqrsService.findById(id, this.actor(patient))
  }

  @Post(':id/messages')
  @HttpCode(201)
  @ApiOperation({ summary: 'Agregar información a mi PQRS' })
  @ApiBody({ type: AddPqrsMessageRequestDto })
  @ApiStandardResponse(PqrsResponseDto, 201)
  @ApiStandardError()
  async addMessage(
    @CurrentPatient() patient: PatientContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddPqrsMessageRequestDto
  ): Promise<PqrsResponseDto> {
    return this.pqrsService.addMessage(id, dto.message, this.actor(patient))
  }

  @Post(':id/rate')
  @HttpCode(200)
  @ApiOperation({ summary: 'Calificar la respuesta (cierra la PQRS)' })
  @ApiBody({ type: RatePqrsRequestDto })
  @ApiStandardResponse(PqrsResponseDto, 200)
  @ApiStandardError()
  async rate(
    @CurrentPatient() patient: PatientContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RatePqrsRequestDto
  ): Promise<PqrsResponseDto> {
    return this.pqrsService.rate(id, dto, this.actor(patient))
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @ApiOperation({ summary: 'Desistir de mi PQRS' })
  @ApiBody({ type: WithdrawPqrsRequestDto })
  @ApiStandardResponse(PqrsResponseDto, 200)
  @ApiStandardError()
  async withdraw(
    @CurrentPatient() patient: PatientContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: WithdrawPqrsRequestDto
  ): Promise<PqrsResponseDto> {
    return this.pqrsService.withdraw(id, dto, this.actor(patient))
  }

  private actor(patient: PatientContext): PqrsActor {
    return { userId: patient.userId, tenantId: patient.tenantId, authorType: 'patient', patientId: patient.patientId }
  }
}
