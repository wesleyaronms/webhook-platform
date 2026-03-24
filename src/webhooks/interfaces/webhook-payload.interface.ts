export interface WebhookBody {
  eventoId: string;
  source: string;
  [key: string]: unknown;
}
