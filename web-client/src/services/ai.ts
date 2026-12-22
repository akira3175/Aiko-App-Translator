import { generateContent, streamInteraction, GeminiRequestError, type GenerateOptions } from "./gemini";
import type { AiTaskSettings, AppSettings, ConfigTask, Provider } from "../types";

export const providers = { gemini: "Gemini", deepseek: "DeepSeek", openrouter: "OpenRouter" };
export const models = {
  gemini: ["gemini-3.5-flash", "gemini-3-flash-preview", "gemini-3.1-flash-lite-preview", "gemini-2.5-flash"],
  openrouter: ["openrouter/free"],
  deepseek: ["deepseek-flash", "deepseek-v4-pro"],
};
export const labels: Record<ConfigTask, string> = {
  translate: "Dịch truyện", polish: "Hiệu đính", glossary: "Tạo glossary",
  characters: "Hồ sơ nhân vật", pronouns: "Xưng hô", review: "AI Review",
};

export function resolveTask(settings: AppSettings, kind: ConfigTask) {
  const task = settings.tasks![kind];
  const config = task.inherit ? settings.defaults! : task;
  return { ...config, model: config.model.trim(), provider: config.provider ?? "gemini" as Provider,
    systemInstruction: task.systemInstruction };
}

export function isFreeRouterId(id: string) {
  return id === "openrouter/free" || /^[~a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+:free$/.test(id);
}

interface CatalogModel {
  id: string;
  architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  pricing?: { prompt?: string; completion?: string; request?: string };
}

export async function freeRouterModels(signal?: AbortSignal) {
  const response = await fetch("https://openrouter.ai/api/v1/models", { signal, credentials: "omit" });
  if (!response.ok) throw new Error("OpenRouter HTTP " + response.status);
  const { data }: { data: CatalogModel[] } = await response.json();
  const zero = (price: unknown) => typeof price === "number" ? price === 0 : typeof price === "string" && /^0(?:\.0+)?$/.test(price);
  const ids = data.filter(m => isFreeRouterId(m.id) && m.id !== "openrouter/free"
    && m.architecture?.input_modalities?.includes("text") && m.architecture.output_modalities?.includes("text")
    && zero(m.pricing?.prompt) && zero(m.pricing?.completion) && zero(m.pricing?.request ?? "0"))
    .map(m => m.id);
  return [...new Set(ids)].sort();
}

export async function chatCompletion(options: GenerateOptions, onText?: (text: string) => void) {
  const { apiKey, model, systemInstruction, prompt, document, signal, thinkingLevel } = options;
  const content = document ? prompt + "\n\nTệp tham chiếu " + document.name + ":\n" + document.content : prompt;
  const router = options.provider === "openrouter";
  const name = router ? "OpenRouter" : "DeepSeek";
  if (router && !isFreeRouterId(model)) throw new Error("Hãy chọn model OpenRouter miễn phí.");
  const off = thinkingLevel === "OFF";
  const response = await fetch(router ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.deepseek.com/chat/completions", {
    method: "POST", signal, redirect: "error",
    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      model, stream: !!onText, max_tokens: options.maxOutputTokens || undefined,
      ...(router ? {
        provider: { max_price: { prompt: 0, completion: 0, request: 0 } },
        temperature: options.temperature,
        reasoning: thinkingLevel && thinkingLevel !== "AUTO"
          ? { effort: off ? "none" : thinkingLevel.toLowerCase(), exclude: true } : undefined,
      } : {
        thinking: { type: off ? "disabled" : "enabled" },
        reasoning_effort: thinkingLevel === "LOW" ? "low" : thinkingLevel === "HIGH" ? "high" : undefined,
        temperature: off ? options.temperature : undefined,
      }),
      messages: [
        ...(systemInstruction ? [{ role: "system", content: systemInstruction }] : []),
        { role: "user", content },
      ],
    }),
  });
  if (!response.ok) throw new GeminiRequestError(name + " HTTP " + response.status, response.status);
  let result = "";
  let finished = false;
  function consume(json: string) {
    const frame = JSON.parse(json);
    const choice = frame.choices?.[0];
    if (frame.error) throw new Error(name + " trả về lỗi khi xử lý yêu cầu.");
    if (!choice) return;
    if (choice.finish_reason && choice.finish_reason !== "stop")
      throw new Error(name + " dừng trước khi hoàn tất (" + choice.finish_reason + ").");
    const text = (choice.delta ?? choice.message)?.content;
    if (typeof text === "string" && text) {
      result += text;
      onText?.(text);
    }
    if (choice.finish_reason === "stop") finished = true;
  }
  if (!onText) consume(await response.text());
  else {
    if (!response.body) throw new Error(name + " không trả về dữ liệu.");
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    try {
      while (!finished) {
        const { value, done } = await reader.read();
        buffer += value ?? "";
        const lines = buffer.split(/\r?\n/);
        buffer = done ? "" : lines.pop()!;
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (data && data !== "[DONE]") consume(data);
        }
        if (done) break;
      }
    } finally { await reader.cancel().catch(() => {}); }
  }
  if (!finished || !result.trim()) throw new Error("Phản hồi " + name + " trống hoặc bị gián đoạn.");
  return result;
}

export function sendAIRequest(
  request: GenerateOptions & { onText?: (text: string) => void },
  geminiStreaming = false,
  resetStream?: () => void,
) {
  const chat = request.provider === "deepseek" || request.provider === "openrouter";
  const onText = chat || geminiStreaming ? request.onText : undefined;
  if (onText) resetStream?.();
  if (chat) return chatCompletion(request, onText);
  if (onText) return streamInteraction({ ...request, onText });
  return generateContent(request);
}
