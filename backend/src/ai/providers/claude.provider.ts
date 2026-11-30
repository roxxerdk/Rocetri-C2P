import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IAiProvider, AiRequest, AiResponse } from '../interfaces/ai-provider.interface';
import { EngineeringInput } from '../../engineering/interfaces/engineering-input.types';

@Injectable()
export class ClaudeProvider implements IAiProvider {
  readonly name = 'claude';
  private readonly logger = new Logger(ClaudeProvider.name);
  private readonly apiKey: string;
  private readonly model: string;
  private readonly workspaceId: string;

  constructor(private readonly configService: ConfigService) {
    this.apiKey = (this.configService.get<string>('anthropic.apiKey') || '').trim();
    this.model = this.configService.get<string>('anthropic.model') || 'claude-3-5-sonnet-20241022';
    this.workspaceId = (this.configService.get<string>('anthropic.workspaceId') || '').trim();
  }

  isAvailable(): boolean {
    return !!this.apiKey;
  }

  async generate(request: AiRequest): Promise<AiResponse> {
    if (!this.isAvailable()) {
      throw new Error('Claude provider is not configured — ANTHROPIC_API_KEY is missing');
    }

    this.logger.log(`Claude generate using configured model: ${this.model}`);

    const payload: Record<string, any> = {
      model: this.model,
      max_tokens: request.maxTokens || 4096,
      temperature: request.temperature ?? 0.2,
      messages: [{ role: 'user', content: request.prompt }],
    };

    if (request.systemPrompt) {
      payload.system = request.systemPrompt;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-api-key': this.apiKey,
      'anthropic-version': '2023-06-01',
    };

    if (this.workspaceId) {
      headers['anthropic-workspace-id'] = this.workspaceId;
    }

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Claude API error (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    return {
      content: data.content?.[0]?.text || '',
      usage: data.usage
        ? {
            promptTokens: data.usage.input_tokens,
            completionTokens: data.usage.output_tokens,
            totalTokens: (data.usage.input_tokens || 0) + (data.usage.output_tokens || 0),
          }
        : undefined,
      metadata: { model: data.model || this.model, id: data.id },
    };
  }

  async generateText(systemPrompt: string, prompt: string): Promise<string> {
    const response = await this.generate({
      systemPrompt,
      prompt,
      temperature: 0,
      maxTokens: 5000,
      responseFormat: 'json',
    });
    return response.content;
  }

  async generateMultimodal(
    systemPrompt: string,
    textPrompt: string,
    inputs: EngineeringInput[],
  ): Promise<string> {
    if (!this.isAvailable()) {
      throw new Error('Claude provider is not configured — ANTHROPIC_API_KEY is missing');
    }

    // BUG-01 FIX: Build the content array and send it directly via fetch,
    // NOT through generate() which would stringify it into a plain text message.
    const content: Array<Record<string, any>> = [{ type: 'text', text: textPrompt }];
    for (const input of inputs) {
      const data = input.data.toString('base64');
      if (input.mimeType === 'application/pdf') {
        content.push({
          type: 'document',
          source: { type: 'base64', media_type: 'application/pdf', data },
        });
      } else if (input.mimeType.startsWith('image/')) {
        content.push({
          type: 'image',
          source: { type: 'base64', media_type: input.mimeType, data },
        });
      } else {
        throw new Error(`Claude extraction does not support input type ${input.mimeType}`);
      }
    }

    this.logger.log(`generateMultimodal: ${inputs.length} input(s), model: ${this.model}`);

    // BUG-14 FIX: Only add workspace header when using a workspace-scoped key.
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-api-key': this.apiKey,
      'anthropic-version': '2023-06-01',
    };
    if (this.workspaceId && this.apiKey.startsWith('sk-ant-usr-')) {
      headers['anthropic-workspace-id'] = this.workspaceId;
    }

    const payload = {
      model: this.model,
      max_tokens: 5000,
      temperature: 0,
      system: systemPrompt,
      messages: [{ role: 'user', content }],
    };

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Claude API error (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    return data.content?.[0]?.text || '';
  }
}
