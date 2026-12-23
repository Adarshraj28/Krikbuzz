import { env } from '../config/env';
import { logger } from '../config/logger';

export interface GenerateOptions {
  system?: string;
  prompt: string;
  maxTokens?: number;
  timeoutMs?: number;
  temperature?: number;
}

export interface AiProvider {
  name: string;
  available: boolean;
  generate(options: GenerateOptions): Promise<string>;
}

class GroqProvider implements AiProvider {
  name = 'groq';
  available = true;
  constructor(private apiKey: string, private model: string) {}

  async generate(options: GenerateOptions): Promise<string> {
    const timeout = options.timeoutMs ?? env.ai.timeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({
          model: this.model,
          temperature: options.temperature ?? 0.4,
          max_tokens: options.maxTokens ?? 80,
          messages: [
            ...(options.system ? [{ role: 'system', content: options.system }] : []),
            { role: 'user', content: options.prompt },
          ],
        }),
      });
      if (!res.ok) throw new Error(`Groq returned ${res.status}`);
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error('Groq returned an empty response');
      return text;
    } finally {
      clearTimeout(timer);
    }
  }
}

class GeminiProvider implements AiProvider {
  name = 'gemini';
  available = true;
  constructor(private apiKey: string, private model: string) {}

  async generate(options: GenerateOptions): Promise<string> {
    const timeout = options.timeoutMs ?? env.ai.timeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(options.system ? { system_instruction: { parts: [{ text: options.system }] } } : {}),
          contents: [{ role: 'user', parts: [{ text: options.prompt }] }],
          generationConfig: {
            temperature: options.temperature ?? 0.4,
            maxOutputTokens: options.maxTokens ?? 80,
          },
        }),
      });
      if (!res.ok) throw new Error(`Gemini returned ${res.status}`);
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
      if (!text) throw new Error('Gemini returned an empty response');
      return text;
    } finally {
      clearTimeout(timer);
    }
  }
}

class NullProvider implements AiProvider {
  name = 'none';
  available = false;
  async generate(): Promise<string> {
    throw new Error('No AI provider configured');
  }
}

let override: AiProvider | null = null;

export function resolveProvider(): AiProvider {
  if (override) return override;
  const wanted = env.ai.provider;
  if ((wanted === 'groq' || wanted === '' || wanted === 'auto') && env.ai.groqApiKey) {
    return new GroqProvider(env.ai.groqApiKey, env.ai.groqModel);
  }
  if ((wanted === 'gemini' || wanted === '' || wanted === 'auto') && env.ai.geminiApiKey) {
    return new GeminiProvider(env.ai.geminiApiKey, env.ai.geminiModel);
  }
  return new NullProvider();
}

export function getAiProvider(): AiProvider {
  return resolveProvider();
}

/** Test seam: force a provider (or pass null to restore env-based resolution). */
export function setAiProviderForTests(provider: AiProvider | null): void {
  override = provider;
}

export async function tryGenerate(options: GenerateOptions): Promise<string | null> {
  const provider = getAiProvider();
  if (!provider.available) return null;
  try {
    return await provider.generate(options);
  } catch (err) {
    logger.warn({ provider: provider.name, err: (err as Error).message }, 'AI generation failed');
    return null;
  }
}
