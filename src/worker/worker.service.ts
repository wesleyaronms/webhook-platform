import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  SQSClient,
  ReceiveMessageCommand,
  DeleteMessageCommand,
  Message,
} from '@aws-sdk/client-sqs';
import { WebhookEvent } from '../webhooks/webhook-event.entity';
import { WebhookBody } from '../webhooks/interfaces/webhook-payload.interface';
import { ExternalIntegrationService } from './external-integration.service';
import { comRetry } from './retry.util';

@Injectable()
export class WorkerService implements OnModuleInit {
  private readonly logger = new Logger(WorkerService.name);
  private client!: SQSClient;
  private queueUrl!: string;
  private rodando = false;

  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(WebhookEvent)
    private readonly webhookRepository: Repository<WebhookEvent>,
    private readonly externalIntegration: ExternalIntegrationService,
  ) {}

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
  }

  async iniciar(): Promise<void> {
    this.rodando = true;
    while (this.rodando) {
      await this.processarMensagens();
      await this.aguardar(5000); // polling a cada 5 segundos
    }
  }

  private async processarMensagens(): Promise<void> {
    const command = new ReceiveMessageCommand({
      QueueUrl: this.queueUrl,
      MaxNumberOfMessages: 10,
      WaitTimeSeconds: 20, // long polling
    });

    const response = await this.client.send(command);
    const mensagens = response.Messages ?? [];

    if (mensagens.length === 0) return;

    this.logger.log(`${mensagens.length} mensagem(ns) recebida(s)`);

    for (const mensagem of mensagens) {
      await this.processarUmaMensagem(mensagem);
    }
  }

  private async processarUmaMensagem(mensagem: Message): Promise<void> {
    if (!mensagem.Body || !mensagem.ReceiptHandle) {
      this.logger.warn('Mensagem recebida com Body ou ReceiptHandle ausentes');
      return;
    }

    const receiptHandle = mensagem.ReceiptHandle;

    try {
      const corpo = JSON.parse(mensagem.Body) as WebhookBody;
      const { eventoId, source } = corpo;

      this.logger.log(`Processando evento ${eventoId} - source: ${source}`);

      //Busca o evento no banco
      const evento = await this.webhookRepository.findOne({
        where: { id: eventoId },
      });

      if (!evento) {
        this.logger.warn(
          `Evento ${eventoId} não encontrado no banco - descartando mensagem`,
        );
        await this.deletarMensagem(receiptHandle);
        return;
      }

      // Verifica idempotência
      if (evento.status === 'PROCESSED') {
        this.logger.warn(
          `Evento ${eventoId} já foi processado - descartando mensagem duplicada`,
        );
        await this.deletarMensagem(receiptHandle);
        return;
      }

      // Atualiza para PROCESSING
      evento.status = 'PROCESSING';
      await this.webhookRepository.save(evento);

      // Aplica roteamento por source
      try {
        await comRetry(
          () => this.rotear(source, corpo),
          { tentativas: 3, delayInicial: 1000, fator: 2 },
          this.logger,
          `Evento ${eventoId}`,
        );

        // Atualiza para PROCESSED
        evento.status = 'PROCESSED';
        await this.webhookRepository.save(evento);

        // Remove mensagem da fila - processamento bem sucecdido
        await this.deletarMensagem(receiptHandle);
        this.logger.log(`Evento ${eventoId} processado com sucesso`);
      } catch (erroIntegracao) {
        // Retry local esgotado — incrementa contador e marca como FAILED
        evento.retryCount += 1;
        evento.status = 'FAILED';
        await this.webhookRepository.save(evento);

        this.logger.error(
          `Evento ${eventoId} falhou após retries locais (tentativa ${evento.retryCount}) — entregando para DLQ`,
        );

        // Não deleta — SQS vai mover para DLQ após maxReceiveCount
        throw erroIntegracao;
      }
    } catch (error) {
      const mensagemErro =
        error instanceof Error ? error.message : String(error);
      this.logger.error(`Erro ao processar mensagem: ${mensagemErro}`);
    }
  }

  private async rotear(
    source: string,
    corpo: Record<string, unknown>,
  ): Promise<void> {
    let endpoint: string | undefined;

    switch (source) {
      case 'payment':
        endpoint = this.configService.get<string>('PAYMENT_ENDPOINT');
        this.logger.log(
          `[ROTEAMENTO] Enviando para handler de pagamento: ${JSON.stringify(corpo.payload)}`,
        );
        break;
      case 'lead':
        endpoint = this.configService.get<string>('LEAD_ENDPOINT');
        this.logger.log(
          `[ROTEAMENTO] Enviando para handler de CRM: ${JSON.stringify(corpo.payload)}`,
        );
        break;
      default:
        this.logger.log(
          `[ROTEAMENTO] Source desconhecido: ${source} — sem endpoint configurado`,
        );
        return;
    }

    if (!endpoint) {
      throw new Error(`Endpoint não configurado para source: ${source}`);
    }

    const payloadTransformado = this.transformar(
      source,
      corpo.payload as Record<string, unknown>,
      corpo.eventoId as string,
    );

    const resultado = await this.externalIntegration.enviarParaEndpoint(
      endpoint,
      payloadTransformado,
    );

    if (!resultado.sucesso) {
      throw new Error(`Falha na integração externa: ${resultado.erro}`);
    }
  }

  private async deletarMensagem(receiptHandle: string): Promise<void> {
    const command = new DeleteMessageCommand({
      QueueUrl: this.queueUrl,
      ReceiptHandle: receiptHandle,
    });
    await this.client.send(command);
  }

  private aguardar(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private transformar(
    source: string,
    payload: Record<string, unknown>,
    eventoId: string,
  ): Record<string, unknown> {
    // Remove campos sensíveis que nunca devem sair do sistema
    const { senha, password, token, cvv, ...payloadLimpo } = payload;

    const base: Record<string, unknown> = {
      ...payloadLimpo,
      _eventoId: eventoId,
      _source: source,
      _processadoEm: new Date().toISOString(),
      _plataforma: 'webhook-platform/1.0',
    };

    // Transformações específicas por source
    switch (source) {
      case 'payment':
        return {
          ...base,
          moeda: (base.currency as string)?.toUpperCase() ?? 'BRL',
          valor: Number(base.amount ?? 0),
        };

      case 'lead':
        return {
          ...base,
          email: (base.email as string).toLowerCase().trim(),
        };

      default:
        return base;
    }
  }
}
