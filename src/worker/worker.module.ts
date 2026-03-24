import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WorkerService } from './worker.service';
import { WebhookEvent } from '../webhooks/webhook-event.entity';
import { SqsModule } from '../sqs/sqs.module';
import { ExternalIntegrationService } from './external-integration.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get('DB_HOST'),
        port: config.get<number>('DB_PORT'),
        username: config.get('DB_USERNAME'),
        password: config.get('DB_PASSWORD'),
        database: config.get('DB_NAME'),
        autoLoadEntities: true,
        synchronize: true,
        entities: [WebhookEvent],
      }),
    }),
    TypeOrmModule.forFeature([WebhookEvent]),
    SqsModule,
  ],
  providers: [WorkerService, ExternalIntegrationService],
})
export class WorkerModule {}
