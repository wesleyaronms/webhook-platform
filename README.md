# Webhook Orchestration & Automation Platform

Uma plataforma de orquestração de webhooks construída com NestJS e PostgreSQL. Recebe eventos externos via API, persiste no banco, processa de forma assíncrona via fila SQS, aplica transformações de payload e roteia para serviços externos com retry e resiliência.

---

## Arquitetura

```
Client / External Service
        │
        ▼
NestJS API (porta 3000)
        │
        ├──► PostgreSQL (histórico + status dos eventos)
        │
        └──► AWS SQS (fila principal)
                │
                ▼
            NestJS Worker (processo separado)
                │
                ├──► Transformação de payload
                ├──► Roteamento por source
                ├──► Serviço externo (HTTP POST via axios)
                ├──► Atualiza status no banco
                └──► DLQ (após 3 falhas)
```

### Decisões arquiteturais

**NestJS como servidor de longa duração.** O Worker roda em polling contínuo, o que exige um processo persistente. Arquiteturas serverless como Lambda seriam incompatíveis com esse modelo.

**Worker como processo separado.** A API e o Worker são processos independentes. A API não sabe o que o Worker faz com a mensagem — desacoplamento real. Em produção, sobem via PM2 na mesma instância.

**SQS com DLQ.** Mensagens que falham 3 vezes são movidas automaticamente para a Dead Letter Queue, sem perda de dados e sem lógica manual de descarte.

**PostgreSQL com jsonb.** Payloads arbitrários são armazenados como `jsonb` — indexável e eficiente. Dados relacionais pedem banco relacional.

**Retry com backoff exponencial local + retry via SQS.** Duas camadas independentes: o Worker tenta 3 vezes com delays crescentes (1s, 2s, 4s) antes de deixar o SQS agir. Evita sobrecarregar serviços externos com falhas transitórias.

---

## Stack

| Camada | Tecnologia |
|---|---|
| Runtime | Node.js LTS |
| Framework | NestJS |
| Linguagem | TypeScript |
| Banco de dados | PostgreSQL (TypeORM) |
| Fila | AWS SQS |
| HTTP Client | axios |
| Simulação local | LocalStack (Docker) |

---

## Estrutura do projeto

```
src/
├── app.module.ts
├── main.ts
├── common/
│   └── guards/
│       └── api-key.guard.ts              # autenticação por API Key
├── sqs/
│   ├── sqs.module.ts
│   └── sqs.service.ts                    # publicação de mensagens na fila
├── webhooks/
│   ├── dto/
│   │   ├── create-webhook.dto.ts
│   │   ├── list-webhooks.dto.ts
│   │   └── update-webhook.dto.ts
│   ├── interfaces/
│   │   └── webhook-payload.interface.ts
│   ├── webhook-event.entity.ts           # entidade PostgreSQL
│   ├── webhooks.controller.ts
│   ├── webhooks.module.ts
│   └── webhooks.service.ts
└── worker/
    ├── external-integration.service.ts   # chamadas HTTP para serviços externos
    ├── retry.util.ts                     # backoff exponencial genérico
    ├── worker.main.ts                    # entry point do Worker
    ├── worker.module.ts
    └── worker.service.ts                 # orquestração do processamento
```

---

## Fluxo de um evento

```
1.  Cliente envia POST /webhooks com x-api-key no header
2.  API valida payload (DTO) e autentica (ApiKeyGuard)
3.  Evento salvo no banco com status RECEIVED
4.  Mensagem publicada no SQS com eventoId, source e payload
5.  API retorna 201 com o evento criado — cliente não espera processamento

    (em paralelo, assincronamente)

6.  Worker consome mensagem da fila (long polling)
7.  Verifica idempotência — se já PROCESSED, descarta
8.  Atualiza status para PROCESSING
9.  Aplica transformação de payload (remove campos sensíveis, normaliza)
10. Tenta rotear para endpoint externo (até 3 vezes com backoff)
11. Sucesso → status PROCESSED, mensagem deletada da fila
12. Falha após retries → status FAILED, retryCount incrementado,
    mensagem volta para fila → após 3 recepções vai para DLQ
```

---

## Pré-requisitos

- Node.js LTS
- npm
- Docker
- AWS CLI
- PostgreSQL

---

## Rodando localmente

### 1. Clonar e instalar dependências

```bash
git clone https://github.com/wesleyaronms/webhook-platform
cd webhook-platform
npm install
```

### 2. Configurar variáveis de ambiente

```bash
cp .env.example .env
```

Preenche o `.env`:

```env
# Banco de dados
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=sua_senha
DB_NAME=webhook_platform

# Autenticação
API_KEY=sua-api-key-local

# AWS SQS (LocalStack em desenvolvimento)
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test
SQS_REGION=us-east-1
SQS_ENDPOINT=http://localhost:4566
SQS_QUEUE_URL=http://localhost:4566/000000000000/webhook-events

# Endpoints externos
PAYMENT_ENDPOINT=https://webhook.site/sua-url
LEAD_ENDPOINT=https://webhook.site/sua-url
```

### 3. Subir o LocalStack

```bash
docker-compose up -d
```

### 4. Criar as filas SQS

```bash
# DLQ primeiro
aws --endpoint-url=http://localhost:4566 sqs create-queue \
  --queue-name webhook-dlq

# Fila principal com DLQ vinculada
aws --endpoint-url=http://localhost:4566 sqs create-queue \
  --queue-name webhook-events \
  --attributes '{
    "RedrivePolicy": "{\"deadLetterTargetArn\":\"arn:aws:sqs:us-east-1:000000000000:webhook-dlq\",\"maxReceiveCount\":\"3\"}",
    "VisibilityTimeout": "30"
  }'
```

### 5. Criar o banco de dados

```bash
psql -U postgres -c "CREATE DATABASE webhook_platform;"
```

### 6. Iniciar a API e o Worker

Em dois terminais separados:

```bash
# Terminal 1 — API
npm run start:dev

# Terminal 2 — Worker
npm run start:worker
```

A API sobe em `http://localhost:3000`. O Worker inicia o polling da fila automaticamente.

---

## Endpoints

### `GET /webhooks/health`
Verifica se a API está no ar. Não requer autenticação.

**Resposta:**
```json
{
  "status": "ok",
  "timestamp": "2025-01-15T10:30:00.000Z"
}
```

---

### `POST /webhooks`
Recebe um webhook. Requer header `x-api-key`.

**Headers:**
```
x-api-key: sua-api-key
Content-Type: application/json
```

**Body:**
```json
{
  "source": "payment",
  "payload": {
    "amount": 299.90,
    "currency": "BRL"
  }
}
```

**Resposta `201`:**
```json
{
  "id": "uuid-gerado",
  "source": "payment",
  "payload": { "amount": 299.90, "currency": "BRL" },
  "status": "RECEIVED",
  "retryCount": 0,
  "createdAt": "2025-01-15T10:30:00.000Z",
  "updatedAt": "2025-01-15T10:30:00.000Z"
}
```

**Sources suportados:** `payment`, `lead`. Outros sources são aceitos mas não roteados para endpoint externo.

---

### `GET /webhooks`
Lista eventos com paginação e filtro opcional por source.

**Query params:**

| Param | Tipo | Padrão | Descrição |
|---|---|---|---|
| `page` | number | 1 | Página atual |
| `limit` | number | 20 | Itens por página (máx. 100) |
| `source` | string | — | Filtro por source |

**Resposta:**
```json
{
  "data": [...],
  "total": 42,
  "page": 1,
  "limit": 20
}
```

---

### `GET /webhooks/failed`
Lista eventos com status `FAILED`, ordenados por `updatedAt` decrescente.

---

### `GET /webhooks/:id`
Busca um evento pelo ID. Retorna `404` se não encontrado.

---

### `PATCH /webhooks/:id/status`
Atualiza o status de um evento manualmente.

**Body:**
```json
{
  "status": "RECEIVED"
}
```

**Status válidos:** `RECEIVED`, `PROCESSING`, `PROCESSED`, `FAILED`.

---

## Ciclo de vida de um evento

```
RECEIVED → PROCESSING → PROCESSED
                      ↘ FAILED (após retries esgotados)
```

| Status | Descrição |
|---|---|
| `RECEIVED` | Evento recebido pela API, aguardando processamento |
| `PROCESSING` | Worker está processando |
| `PROCESSED` | Processado e entregue com sucesso |
| `FAILED` | Falhou após todos os retries locais |

---

## Resiliência

### Retry com backoff exponencial

O Worker tenta processar cada mensagem até 3 vezes localmente antes de desistir:

| Tentativa | Delay antes da próxima |
|---|---|
| 1 | 1 segundo |
| 2 | 2 segundos |
| 3 | Lança erro → SQS assume |

### Dead Letter Queue

Mensagens que o Worker não consegue processar após 3 recepções do SQS são movidas automaticamente para `webhook-dlq`. Nenhuma mensagem é perdida.

### Idempotência

Antes de processar, o Worker verifica se o evento já tem status `PROCESSED`. Mensagens duplicadas são descartadas silenciosamente.

### VisibilityTimeout

Ao receber uma mensagem, ela fica invisível para outros consumidores por 30 segundos. Se o Worker travar sem deletar a mensagem, ela volta para a fila automaticamente.

---

## Transformação de payload

Antes de enviar para o endpoint externo, o Worker aplica:

- Remoção de campos sensíveis: `senha`, `password`, `token`, `cvv`
- Adição de metadados: `_eventoId`, `_source`, `_processadoEm`, `_plataforma`
- Normalização por source:
  - `payment`: `currency` em maiúsculas, `amount` convertido para número
  - `lead`: `email` em minúsculas e sem espaços

---

## Segurança

- Endpoints de escrita protegidos por `x-api-key` no header
- Credenciais nunca no código — sempre via variáveis de ambiente
- `.env` no `.gitignore`
- Campos sensíveis removidos do payload antes de qualquer envio externo

---

## Autor

Wesley Aron — Projeto de portfólio desenvolvido como parte de estudo
