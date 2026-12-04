import assert from "node:assert/strict";
import { test } from "node:test";
import { OllamaProvider } from "../src/models/ollama-provider.js";

test("sends non-streaming chat to local Ollama and returns usage metadata", async () => {
  let requestedUrl = "";
  let requestBody: Record<string, unknown> = {};
  const provider = new OllamaProvider({
    fetchImplementation: async (input, init) => {
      requestedUrl = String(input);
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({
        model: "qwen-local",
        message: { content: "Ready" },
        prompt_eval_count: 12,
        eval_count: 4,
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  const result = await provider.generate({
    model: "qwen-local",
    contextWindow: 8_192,
    messages: [{ role: "user", content: "Status?" }],
  });
  assert.equal(requestedUrl, "http://127.0.0.1:11434/api/chat");
  assert.equal(requestBody.stream, false);
  assert.equal((requestBody.options as { num_ctx: number }).num_ctx, 8_192);
  assert.equal(result.content, "Ready");
  assert.equal(result.inputTokens, 12);
});

test("rejects empty model requests", async () => {
  const provider = new OllamaProvider();
  await assert.rejects(provider.generate({ model: " ", messages: [{ role: "user", content: "hi" }] }), /model name/);
});
