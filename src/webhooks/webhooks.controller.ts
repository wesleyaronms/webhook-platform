import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { WebhooksService } from './webhooks.service';
import { CreateWebhookDto } from './dto/create-webhook.dto';
import { ListWebhooksDto } from './dto/list-webhooks.dto';
import { UpdateWebhookDto } from './dto/update-webhook.dto';
import { ApiKeyGuard } from '../common/guards/api-key.guard';
import { WebhookEvent } from './webhook-event.entity';

@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @Get('health')
  health(): object {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  @Post()
  @UseGuards(ApiKeyGuard)
  async criar(@Body() dto: CreateWebhookDto) {
    return this.webhooksService.criar(dto);
  }

  @Get()
  async listar(@Query() query: ListWebhooksDto) {
    return this.webhooksService.listar(query);
  }

  @Get('failed')
  async listarFalhados(): Promise<WebhookEvent[]> {
    return this.webhooksService.listarFalhados();
  }

  @Get(':id')
  async buscarPorId(@Param('id') id: string) {
    return this.webhooksService.buscarPorId(id);
  }

  @Patch(':id/status')
  async atualizarStatus(
    @Param('id') id: string,
    @Body() dto: UpdateWebhookDto,
  ) {
    return this.webhooksService.atualizarStatus(id, dto);
  }
}
