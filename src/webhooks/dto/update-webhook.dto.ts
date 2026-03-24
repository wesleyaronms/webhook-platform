import { IsIn } from 'class-validator';
import type { WebhookStatus } from '../webhook-event.entity';

export class UpdateWebhookDto {
  @IsIn(['RECEIVED', 'PROCESSING', 'PROCESSED', 'FAILED'])
  status!: WebhookStatus;
}
