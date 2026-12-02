import { Controller, Get, HttpCode, Param, Query } from '@nestjs/common'
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger'
import { Public } from 'src/decorators/request/public.decorator'
import { ApiStandardError } from 'src/decorators/swagger/error.decorator'
import { ApiStandardResponse } from 'src/decorators/swagger/response.decorator'
import { ContactChannelService } from '../services/contact-channel.service'
import { ContactChannelQueryRequestDto } from '../dto/request/contact-channel-query-request.dto'
import { ContactChannelResponseDto } from '../dto/response/contact-response.dto'

/** Información de contacto y urgencias disponible sin iniciar sesión. */
@ApiTags('Público')
@Public()
@Controller('public/hospitals/:slug')
export class ContactPublicController {
  constructor(private readonly channelService: ContactChannelService) {}

  @Get('contact-channels')
  @HttpCode(200)
  @ApiOperation({ summary: 'Canales de contacto del hospital' })
  @ApiParam({ name: 'slug', example: 'hospital-central' })
  @ApiStandardResponse(ContactChannelResponseDto, 200)
  @ApiStandardError()
  async channels(@Param('slug') slug: string, @Query() query: ContactChannelQueryRequestDto): Promise<ContactChannelResponseDto[]> {
    return this.channelService.listPublic(slug, query)
  }

  @Get('emergency')
  @HttpCode(200)
  @ApiOperation({ summary: 'Líneas de urgencias y ambulancias del hospital' })
  @ApiParam({ name: 'slug', example: 'hospital-central' })
  @ApiStandardResponse(ContactChannelResponseDto, 200)
  @ApiStandardError()
  async emergency(@Param('slug') slug: string): Promise<ContactChannelResponseDto[]> {
    return this.channelService.listPublic(slug, { emergencyOnly: true })
  }
}
