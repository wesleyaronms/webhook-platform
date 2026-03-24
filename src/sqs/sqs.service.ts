import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';

@Injectable()
export class SqsService implements OnModuleInit {
  private readonly logger = new Logger(SqsService.name);
  private client!: SQSClient;
  private queueUrl!: string;

  constructor(private readonly configService: ConfigService) {}

  onModuleInit() {
    this.client = new SQSClient({
      region: this.configService.get<string>('SQS_REGION'),
      endpoint: this.configService.get<string>('SQS_ENDPOINT'),
      credentials: {
        accessKeyId:
          this.configService.get<string>('AWS_ACCESS_KEY_ID') ?? 'test',
        secretAccessKey:
          this.configService.get<string>('AWS_SECRET_ACCESS_KEY') ?? 'test',
      },
    });

    this.queueUrl = this.configService.get<string>('SQS_QUEUE_URL') ?? '';
    this.logger.log('SQS client inicializado');
  }

  async publicar(mensagem: Record<string, unknown>): Promise<void> {
    const command = new SendMessageCommand({
      QueueUrl: this.queueUrl,
      MessageBody: JSON.stringify(mensagem),
    });

    await this.client.send(command);
    this.logger.log(`Mensagem publicada na fila: ${JSON.stringify(mensagem)}`);
  }
}
