export interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ModelGenerationRequest {
  model: string;
  messages: ModelMessage[];
  temperature?: number;
  maxOutputTokens?: number;
  contextWindow?: number;
  signal?: AbortSignal;
}

export interface ModelGenerationResult {
  provider: string;
  model: string;
  content: string;
  inputTokens?: number;
  outputTokens?: number;
  durationMilliseconds: number;
}

export interface ModelProvider {
  generate(request: ModelGenerationRequest): Promise<ModelGenerationResult>;
}
