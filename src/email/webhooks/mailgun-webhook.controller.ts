import { Body, Controller, HttpCode, Post } from '@nestjs/common'
import { ApiExcludeController } from '@nestjs/swagger'
import { Public } from 'src/decorators/request/public.decorator'
import { MailgunWebhookResult, MailgunWebhookService } from './mailgun-webhook.service'

/** Webhooks de Mailgun. Público (sin JWT): la autenticidad la da la firma HMAC con `MAILGUN_WEBHOOK_SIGNING_KEY`. */
@ApiExcludeController()
@Controller('webhooks')
export class MailgunWebhookController {
  constructor(private readonly service: MailgunWebhookService) {}

  @Public()
  @Post('mailgun')
  @HttpCode(200)
  async mailgun(@Body() body: Record<string, unknown>): Promise<MailgunWebhookResult> {
    return this.service.handle(body)
  }
}
