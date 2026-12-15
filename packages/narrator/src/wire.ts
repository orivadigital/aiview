import type { NarrationRequest } from '@aiview/engine';
import Anthropic from '@anthropic-ai/sdk';
import { ANSWER_TOKENS, schema, system, user } from './prompt';
import type { LoginId, Provider, Tier } from './providers';

/** `fetch`, or something that behaves like it (the desktop app sends requests through its native side). */
export type Send = typeof fetch;

export interface Answer {
  /** What the model wrote, or nothing when it declined or was cut off. */
  text: string | undefined;
  input: number;
  output: number;
}

/** Why explanations are not arriving, when they are not. */
export type Trouble = 'key' | 'slow_down' | 'model' | 'unreachable' | 'missing' | 'login';

/** A provider said no. `status` tells a wrong key (401, 403) from being asked to slow down (429). */
export class ProviderError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Set when the reason is already known and need not be read from `status`. */
    readonly trouble?: Trouble,
  ) {
    super(message);
  }
}

/** What an agent app printed when it was asked one question and left. */
export interface Ran {
  /** How it ended: 0 when all went well. */
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * Asks an agent app installed on the person's computer one question, using the
 * login it already has. The shell does the running; a window cannot. It fails
 * with a `ProviderError` whose trouble is `missing` when the app is not installed.
 */
export type Run = (
  app: LoginId,
  question: { system: string; prompt: string; model?: string },
) => Promise<Ran>;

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
  /** How to reach an agent app, for a provider that uses the person's login. */
  run?: Run;
}

/** Stands where a key would go when the native side adds the real one. */
export const KEY_ELSEWHERE = 'kept-by-aiview';

/** Room for a model that reasons before it answers and cannot be told not to. */
const REASONING_ROOM = 1024;

export function ask(call: Call): Promise<Answer> {
  if (call.provider.wire === 'cli') return askApp(call);
  return call.provider.wire === 'anthropic' ? askClaude(call) : askCompatible(call);
}

/** Words an agent app uses when it wants the person to sign in again. */
const SIGN_IN = /log ?in|sign(ed)? ?in|logged out|unauthori[sz]ed|authenticat|credential|\b401\b/i;
const SLOW_DOWN = /rate limit|usage limit|quota|too many requests|\b429\b/i;
const NO_MODEL = /model/i;

/** Roughly four characters a token: close enough for a daily allowance when the app reports nothing. */
const guess = (text: string) => Math.ceil(text.length / 4);

/**
 * Reads what an agent app printed. Each prints its answer a little differently
 * (Claude under `result`, Gemini and Antigravity under `response`, Codex as
 * plain text), so this takes whichever is there.
 */
export function readRan(ran: Ran, asked: string): Answer {
  const printed = ran.stdout.trim();
  let text: string | undefined = printed;
  let input: number | undefined;
  let output: number | undefined;
  let failed = ran.code !== 0;
  let why = '';
  try {
    const body = JSON.parse(printed) as {
      result?: unknown;
      response?: unknown;
      is_error?: unknown;
      status?: unknown;
      error?: unknown;
      usage?: Record<string, unknown>;
    };
    // Only an envelope has these fields. Codex prints the answer itself, which is JSON too.
    const envelope =
      body &&
      typeof body === 'object' &&
      ['result', 'response', 'is_error', 'status', 'error'].some((field) => field in body);
    if (envelope) {
      const answer = body.result ?? body.response;
      text = typeof answer === 'string' ? answer : undefined;
      if (body.is_error === true || body.status === 'error' || (body.error && !text)) {
        failed = true;
        why =
          typeof body.error === 'string'
            ? body.error
            : ((body.error as { message?: string } | undefined)?.message ?? text ?? '');
      }
      const count = (name: string) => {
        const value = body.usage?.[name];
        return typeof value === 'number' ? value : 0;
      };
      if (body.usage) {
        input =
          count('input_tokens') +
          count('cache_read_input_tokens') +
          count('cache_creation_input_tokens') +
          count('cache_read_tokens');
        output = count('output_tokens') + count('thinking_tokens');
      }
    }
  } catch {
    // Not JSON: the answer is the text itself.
  }
  if (failed) {
    const said = (why || ran.stderr.trim() || printed).slice(-600);
    const trouble: Trouble = SIGN_IN.test(said)
      ? 'login'
      : SLOW_DOWN.test(said)
        ? 'slow_down'
        : NO_MODEL.test(said)
          ? 'model'
          : 'unreachable';
    throw new ProviderError(0, said || `exit ${ran.code}`, trouble);
  }
  return {
    text: text || undefined,
    input: input || guess(asked),
    output: output || guess(text ?? ''),
  };
}

async function askApp(call: Call): Promise<Answer> {
  const { provider, tier, request, run } = call;
  if (!run) throw new ProviderError(0, 'This shell cannot run agent apps.', 'missing');
  const question = { system: system(request.locale), prompt: user(request) };
  const ran = await run(provider.id as LoginId, {
    ...question,
    ...(tier.model ? { model: tier.model } : {}),
  });
  return readRan(ran, question.system + question.prompt);
}

/** One small question, to find out whether the app answers with the login it has. */
export async function tryApp(provider: Provider, run: Run): Promise<void> {
  const question = { system: 'Answer with the single word OK.', prompt: 'OK?' };
  const model = provider.quick.model;
  readRan(await run(provider.id as LoginId, { ...question, ...(model ? { model } : {}) }), '');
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
