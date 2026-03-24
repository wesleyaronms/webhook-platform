import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';
import { WorkerService } from './worker.service';
import { Logger } from '@nestjs/common';

async function bootstrap() {
  const logger = new Logger('WorkerBootstrap');
  const app = await NestFactory.createApplicationContext(WorkerModule);
  const workerService = app.get(WorkerService);

  logger.log('Worker iniciado - aguardando mensagem...');
  await workerService.iniciar();
}

bootstrap();
