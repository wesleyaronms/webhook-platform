import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError } from 'axios';

export interface IntegrationResult {
  sucesso: boolean;
  statusCode?: number;
  erro?: string;
}

@Injectable()
export class ExternalIntegrationService {
  private readonly logger = new Logger(ExternalIntegrationService.name);

  constructor(private readonly configService: ConfigService) {}

  async enviarParaEndpoint(
    endpoint: string,
    payload: Record<string, unknown>,
  ): Promise<IntegrationResult> {
    try {
      const response = await axios.post(endpoint, payload, {
        timeout: 5000,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'webhook-platform/0.1',
        },
      });

      this.logger.log(
        `Integração bem sucedida: ${endpoint} → ${response.status}`,
      );
      return { sucesso: true, statusCode: response.status };
    } catch (error) {
      if (error instanceof AxiosError) {
        const statusCode = error.response?.status;
        const mensagem = error.message;
        this.logger.warn(
          `Integração falhou: ${endpoint} → ${statusCode ?? 'sem resposta'} - ${mensagem}`,
        );
        return { sucesso: false, statusCode, erro: mensagem };
      }

      const mensagem = error instanceof Error ? error.message : String(error);
      this.logger.error(`Erro inesperado na integração: ${mensagem}`);
      return { sucesso: false, erro: mensagem };
    }
  }
}
