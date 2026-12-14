import type { ModelGenerationRequest, ModelGenerationResult, ModelProvider } from "./provider.js";

interface OllamaChatResponse {
  model?: string;
  message?: { content?: string };
  prompt_eval_count?: number;
  eval_count?: number;
}

export interface OllamaProviderOptions {
  baseUrl?: string;
  timeoutMilliseconds?: number;
  fetchImplementation?: typeof fetch;
}

export class OllamaProvider implements ModelProvider {
  private readonly baseUrl: string;
  private readonly timeoutMilliseconds: number;
  private readonly fetchImplementation: typeof fetch;

  constructor(options: OllamaProviderOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "http://127.0.0.1:11434").replace(/\/$/, "");
    this.timeoutMilliseconds = Math.max(1_000, Math.min(600_000, options.timeoutMilliseconds ?? 120_000));
    this.fetchImplementation = options.fetchImplementation ?? fetch;
  }

  async generate(request: ModelGenerationRequest): Promise<ModelGenerationResult> {
    if (!request.model.trim()) throw new Error("A local model name is required");
    if (request.messages.length === 0) throw new Error("At least one model message is required");
    const startedAt = Date.now();

    const response = await this.fetchImplementation(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: request.signal ? AbortSignal.any([request.signal, AbortSignal.timeout(this.timeoutMilliseconds)]) : AbortSignal.timeout(this.timeoutMilliseconds),
      body: JSON.stringify({
        model: request.model,
        messages: request.messages,
        stream: false,
        options: {
          ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
          ...(request.maxOutputTokens !== undefined ? { num_predict: request.maxOutputTokens } : {}),
          ...(request.contextWindow !== undefined ? { num_ctx: Math.max(2_048, Math.min(32_768, Math.floor(request.contextWindow))) } : {}),
        },
      }),
    });

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 1_000);
      throw new Error(`Ollama request failed with HTTP ${response.status}: ${detail}`);
    }

    const payload = await response.json() as OllamaChatResponse;
    const content = payload.message?.content;
    if (typeof content !== "string") throw new Error("Ollama returned no message content");

    return {
      provider: "ollama",
      model: payload.model ?? request.model,
      content,
      ...(typeof payload.prompt_eval_count === "number" ? { inputTokens: payload.prompt_eval_count } : {}),
      ...(typeof payload.eval_count === "number" ? { outputTokens: payload.eval_count } : {}),
      durationMilliseconds: Date.now() - startedAt,
    };
  }
}
