import type { NarrationRequest } from '@aiview/engine';
import Anthropic from '@anthropic-ai/sdk';
import { ANSWER_TOKENS, schema, system, user } from './prompt';
import type { Provider, Tier } from './providers';

/** `fetch`, or something that behaves like it (the desktop app sends requests through its native side). */
export type Send = typeof fetch;

export interface Answer {
  /** What the model wrote, or nothing when it declined or was cut off. */
  text: string | undefined;
  input: number;
  output: number;
}

/** A provider said no. `status` tells a wrong key (401, 403) from being asked to slow down (429). */
export class ProviderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface Call {
  provider: Provider;
  tier: Tier;
  request: NarrationRequest;
  send: Send;
  /**
   * The key, when this process holds it. The desktop app does not: its native
   * side keeps the key and puts it on the request, so this stays a placeholder.
   */
  key?: string;
}

/** Stands where a key would go when the native side adds the real one. */
export const KEY_ELSEWHERE = 'kept-by-aiview';

/** Room for a model that reasons before it answers and cannot be told not to. */
const REASONING_ROOM = 1024;

export function ask(call: Call): Promise<Answer> {
  return call.provider.wire === 'anthropic' ? askClaude(call) : askCompatible(call);
}

function answerTokens({ request, tier }: Call): number {
  const tokens = ANSWER_TOKENS[request.depth ? 'deep' : 'quick'][request.kind];
  return tier.reasons ? tokens + REASONING_ROOM : tokens;
}

async function askClaude(call: Call): Promise<Answer> {
  const { provider, tier, request, send } = call;
  const client = new Anthropic({
    apiKey: call.key ?? KEY_ELSEWHERE,
    baseURL: provider.baseUrl,
    fetch: send,
    // The explanation is a nicety: one retry, then give up until the person looks again.
    maxRetries: 1,
    // The key is not in this window; see `Call.key`.
    dangerouslyAllowBrowser: true,
  });
  const base = {
    model: tier.model,
    max_tokens: answerTokens(call),
    system: system(request.locale),
    messages: [{ role: 'user' as const, content: user(request) }],
  };
  const output_config = {
    effort: 'low' as const,
    format: { type: 'json_schema' as const, schema: schema(request.kind) },
  };

  try {
    // Sonnet 5.5 cannot switch thinking off outright; `between_tools` is its spelling of "do not think
    // before answering". It may also decline on safety grounds, so a fallback model is allowed.
    const message = tier.model.startsWith('claude-sonnet-5-5')
      ? await client.beta.messages.create({
          ...base,
          output_config,
          thinking: { type: 'between_tools' },
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
        })
      : await client.messages.create({
          ...base,
          output_config,
          // Haiku thinks by default. A three-sentence explanation does not need it.
          ...(tier.model.startsWith('claude-haiku') ? { thinking: { type: 'disabled' } } : {}),
        });
    const usage = message.usage;
    const input =
      usage.input_tokens +
      (usage.cache_read_input_tokens ?? 0) +
      (usage.cache_creation_input_tokens ?? 0);
    // A refusal or a cut-off answer has no usable content, but was still paid for.
    const whole = message.stop_reason === 'end_turn';
    const text = whole
      ? message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('')
      : undefined;
    return { text: text || undefined, input, output: usage.output_tokens };
  } catch (error) {
    if (error instanceof Anthropic.APIError)
      throw new ProviderError(error.status ?? 0, error.message);
    throw error;
  }
}

interface Completion {
  choices?: { message?: { content?: string | null }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
}

/** The chat-completions format that OpenAI, Gemini, Grok, DeepSeek and local servers all accept. */
async function askCompatible(call: Call): Promise<Answer> {
  const { provider, tier, request, send } = call;
  const response = await send(`${provider.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(provider.keyless ? {} : { authorization: `Bearer ${call.key ?? KEY_ELSEWHERE}` }),
    },
    body: JSON.stringify({
      model: tier.model,
      messages: [
        { role: 'system', content: system(request.locale) },
        { role: 'user', content: user(request) },
      ],
      [provider.cap]: answerTokens(call),
      response_format: { type: 'json_object' },
      ...tier.extra,
    }),
  });
  const body = (await response.json().catch(() => ({}))) as Completion;
  if (!response.ok)
    throw new ProviderError(response.status, body.error?.message ?? `HTTP ${response.status}`);
  const choice = body.choices?.[0];
  return {
    text: choice?.finish_reason === 'stop' ? (choice.message?.content ?? undefined) : undefined,
    input: body.usage?.prompt_tokens ?? 0,
    output: body.usage?.completion_tokens ?? 0,
  };
}

/** The models a provider offers this key, so settings can tell a person when a name is wrong. */
export async function listModels(provider: Provider, send: Send, key?: string): Promise<string[]> {
  if (provider.wire === 'anthropic') {
    const client = new Anthropic({
      apiKey: key ?? KEY_ELSEWHERE,
      baseURL: provider.baseUrl,
      fetch: send,
      maxRetries: 0,
      dangerouslyAllowBrowser: true,
    });
    try {
      const names: string[] = [];
      for await (const model of client.models.list()) names.push(model.id);
      return names;
    } catch (error) {
      if (error instanceof Anthropic.APIError)
        throw new ProviderError(error.status ?? 0, error.message);
      throw error;
    }
  }
  const response = await send(`${provider.baseUrl.replace(/\/$/, '')}/models`, {
    headers: provider.keyless ? {} : { authorization: `Bearer ${key ?? KEY_ELSEWHERE}` },
  });
  const body = (await response.json().catch(() => ({}))) as {
    data?: { id?: string }[];
    error?: { message?: string };
  };
  if (!response.ok)
    throw new ProviderError(response.status, body.error?.message ?? `HTTP ${response.status}`);
  // Gemini's compatible endpoint prefixes names with "models/".
  return (body.data ?? []).flatMap((model) =>
    model.id ? [model.id.replace(/^models\//, '')] : [],
  );
}
