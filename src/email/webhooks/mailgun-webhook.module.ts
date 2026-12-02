import { Module } from '@nestjs/common'
import { MailgunWebhookController } from './mailgun-webhook.controller'
import { MailgunWebhookService } from './mailgun-webhook.service'

/** Webhooks de Mailgun: rebotes, quejas y bajas → estado del envío y lista de supresión. */
@Module({
  controllers: [MailgunWebhookController],
  providers: [MailgunWebhookService]
})
export class MailgunWebhookModule {}
