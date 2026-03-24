import { IsString, IsNotEmpty, IsObject } from 'class-validator';

export class CreateWebhookDto {
  @IsString()
  @IsNotEmpty()
  source!: string;

  @IsObject()
  payload!: Record<string, unknown>;
}
