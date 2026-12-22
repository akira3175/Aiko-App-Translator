import { afterEach, describe, expect, it, vi } from "vitest";
import { chatCompletion, freeRouterModels, resolveTask } from "./ai";
import type { AppSettings } from "../types";

const base = { apiKey: "dummy", model: "deepseek-flash", systemInstruction: "Translate", prompt: "hello" };
afterEach(() => vi.unstubAllGlobals());

describe("AI providers", () => {
  it("inherits provider settings while retaining each task instruction", () => {
    const task = { model: "gemini-custom", systemInstruction: "Review", maxOutputTokens: null };
    const settings: AppSettings = { id: "app", rememberApiKey: false, model: "legacy", maxOutputTokens: 1,
      defaults: { ...task, model: base.model, provider: "deepseek", systemInstruction: "", temperature: 0 },
      tasks: { translate: { ...task, inherit: true }, review: task, polish: task, characters: task, glossary: task, pronouns: task } };
    expect(resolveTask(settings,"translate")).toMatchObject({ provider: "deepseek", model: base.model, temperature: 0, systemInstruction: "Review" });
    expect(resolveTask(settings,"review")).toMatchObject({ provider: "gemini", model: task.model });
  });

  it("sends a reference, temperature and bearer key only to DeepSeek", async () => {
    const mock = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }));
    vi.stubGlobal("fetch", mock);
    expect(await chatCompletion({ ...base, thinkingLevel: "OFF", temperature: 0, maxOutputTokens: 999,
      document: { name: "characters.md", content: "Alice", mimeType: "text/markdown" } })).toBe("ok");
    const [url, init] = mock.mock.calls[0];
    expect(url).toBe("https://api.deepseek.com/chat/completions");
    expect(init.headers.Authorization).toBe("Bearer dummy");
    expect(JSON.parse(init.body)).toMatchObject({ temperature: 0, max_tokens: 999, thinking: { type: "disabled" },
      messages: [{ role: "system" }, { role: "user", content: expect.stringContaining("Alice") }] });
  });

  it("streams split UTF-8 and skips reasoning", async () => {
    const bytes = new TextEncoder().encode('data: {"choices":[{"delta":{"reasoning_content":"ignore"}}]}\r\ndata: {"choices":[{"delta":{"content":"chào"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n');
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new ReadableStream({
      start(ctrl) { for (const byte of bytes) ctrl.enqueue(Uint8Array.of(byte)); ctrl.close(); },
    }))));
    const output = vi.fn();
    expect(await chatCompletion(base, output)).toBe("chào");
    expect(output.mock.calls).toEqual([["chào"]]);
  });

  it("rejects truncated streams and exposes rate limits for key rotation", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response('data: {"choices":[{"delta":{"content":"abc"}}]}\n'))
      .mockResolvedValueOnce(new Response("", { status: 429 })));
    await expect(chatCompletion(base, vi.fn())).rejects.toThrow(/gián đoạn/);
    await expect(chatCompletion(base)).rejects.toMatchObject({ status: 429 });
  });
});

describe("OpenRouter free models", () => {
  it("requires text input and output, a free id and zero pricing", async () => {
    const item = { id: "test/example:free", architecture: { input_modalities: ["text"], output_modalities: ["text"] },
      pricing: { prompt: "0.00", completion: "0" } };
    const mock = vi.fn().mockResolvedValue(Response.json({ data: [
      item, item, { ...item, id: "test/paid" }, { ...item, id: "test/request:free", pricing: { ...item.pricing, request: "0.5" } },
      { ...item, id: "test/audio:free", architecture: { ...item.architecture, output_modalities: ["audio"] } },
      { ...item, id: "test/unknown:free", pricing: {} },
    ] }));
    vi.stubGlobal("fetch", mock);
    expect(await freeRouterModels()).toEqual([item.id]);
    expect(mock.mock.calls[0][1].headers).toBeUndefined();
  });

  it("blocks paid ids and caps routing prices on the OpenRouter endpoint", async () => {
    const mock = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }));
    vi.stubGlobal("fetch", mock);
    const request = { ...base, provider: "openrouter" as const };
    await expect(chatCompletion(request)).rejects.toThrow(/miễn phí/);
    expect(mock).not.toHaveBeenCalled();
    await chatCompletion({ ...request, model: "openrouter/free", thinkingLevel: "LOW" });
    const [url, init] = mock.mock.calls[0];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    const body = JSON.parse(init.body);
    expect(body.provider.max_price).toEqual({ prompt: 0, completion: 0, request: 0 });
    expect(body.reasoning.effort).toBe("low");
    expect(body.thinking).toBeUndefined();
  });
});
