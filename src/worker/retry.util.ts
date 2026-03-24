import { Logger } from '@nestjs/common';

export interface RetryOptions {
  tentativas: number;
  delayInicial: number;
  fator: number;
}

export async function comRetry<T>(
  operacao: () => Promise<T>,
  opcoes: RetryOptions,
  logger: Logger,
  contexto: string,
): Promise<T> {
  let ultimoErro: Error = new Error('Falha desconhecida');

  for (let tentativa = 1; tentativa <= opcoes.tentativas; tentativa++) {
    try {
      return await operacao();
    } catch (error) {
      ultimoErro = error instanceof Error ? error : new Error(String(error));

      if (tentativa === opcoes.tentativas) {
        logger.error(
          `${contexto} — todas as ${opcoes.tentativas} tentativas falharam`,
        );
        break;
      }

      const delay = opcoes.delayInicial * Math.pow(opcoes.fator, tentativa - 1);
      logger.warn(
        `${contexto} — tentativa ${tentativa}/${opcoes.tentativas} falhou. Aguardando ${delay}ms...`,
      );
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw ultimoErro;
}
