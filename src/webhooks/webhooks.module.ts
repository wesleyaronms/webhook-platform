import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WebhooksController } from './webhooks.controller';
import { WebhooksService } from './webhooks.service';
import { WebhookEvent } from './webhook-event.entity';
import { SqsModule } from '../sqs/sqs.module';

@Module({
  imports: [TypeOrmModule.forFeature([WebhookEvent]), SqsModule],
  controllers: [WebhooksController],
  providers: [WebhooksService],
})
export class WebhooksModule {}
