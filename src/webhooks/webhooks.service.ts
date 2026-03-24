import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateWebhookDto } from './dto/create-webhook.dto';
import { WebhookEvent } from './webhook-event.entity';
import { ListWebhooksDto } from './dto/list-webhooks.dto';
import { UpdateWebhookDto } from './dto/update-webhook.dto';
import { SqsService } from '../sqs/sqs.service';

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    @InjectRepository(WebhookEvent)
    private readonly webhookRepository: Repository<WebhookEvent>,
    private readonly sqsService: SqsService,
  ) {}

  async criar(dto: CreateWebhookDto): Promise<WebhookEvent> {
    const evento = this.webhookRepository.create({
      source: dto.source,
      payload: dto.payload,
      status: 'RECEIVED',
    });

    const salvo = await this.webhookRepository.save(evento);
    this.logger.log(`Evento recebido: ${salvo.id} - ${salvo.source}`);

    await this.sqsService.publicar({
      eventoId: salvo.id,
      source: salvo.source,
      payload: salvo.payload,
    });

    return salvo;
  }

  async listar(query: ListWebhooksDto): Promise<{
    data: WebhookEvent[];
    total: number;
    page: number;
    limit: number;
  }> {
    const { page = 1, limit = 20, source } = query;

    const qb = this.webhookRepository
      .createQueryBuilder('event')
      .orderBy('event.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (source) {
      qb.where('event.source = :source', { source });
    }

    const [data, total] = await qb.getManyAndCount();

    return { data, total, page, limit };
  }

  async buscarPorId(id: string): Promise<WebhookEvent> {
    const evento = await this.webhookRepository.findOne({ where: { id } });
    if (!evento) {
      throw new NotFoundException(`Evento com id ${id} não encontrado`);
    }
    return evento;
  }

  async atualizarStatus(
    id: string,
    dto: UpdateWebhookDto,
  ): Promise<WebhookEvent> {
    const evento = await this.buscarPorId(id);
    evento.status = dto.status;
    return this.webhookRepository.save(evento);
  }

  async listarFalhados(): Promise<WebhookEvent[]> {
    return this.webhookRepository.find({
      where: { status: 'FAILED' },
      order: { updatedAt: 'DESC' },
    });
  }
}
