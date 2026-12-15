import type { NarrationRequest } from '@aiview/engine';
import { describe, expect, it } from 'vitest';
import {
  createNarrator,
  DEFAULT_SETTINGS,
  listModels,
  memoryKeep,
  type NarratorSettings,
  PROVIDERS,
  parse,
  type Send,
  user,
  worth,
} from '../src';

const lines = (count: number, mark?: 'add') =>
  Array.from({ length: count }, (_, index) => ({ text: `const value${index} = ${index};`, mark }));

const code = (
  over: Partial<Extract<NarrationRequest, { kind: 'code' }>> = {},
): NarrationRequest => ({
  kind: 'code',
  locale: 'pt-BR',
  file: 'app/api/subscribe/route.ts',
  language: 'typescript',
  action: 'created',
  lines: lines(8),
  ...over,
});

const failed: NarrationRequest = {
  kind: 'tests',
  locale: 'en',
  cases: [
    { name: 'accepts a valid email', status: 'pass' },
    { name: 'rejects an empty email', status: 'fail', message: 'expected 200 to be 400' },
  ],
};

// biome-ignore lint/suspicious/noExplicitAny: request bodies differ per provider and are asserted field by field
type Sent = any;

/** A provider that answers every request the same way and remembers what it was sent. */
function provider(reply: (url: string, body: Sent) => { status?: number; json: unknown }) {
  const calls: { url: string; headers: Headers; body: Sent }[] = [];
  const send: Send = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const raw = init?.body ?? (input instanceof Request ? await input.text() : undefined);
    const body = typeof raw === 'string' ? JSON.parse(raw) : undefined;
    calls.push({ url, headers: new Headers(init?.headers), body });
    const { status = 200, json } = reply(url, body);
    return new Response(JSON.stringify(json), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { calls, send };
}

const claude = (text: string, stop = 'end_turn') => ({
  json: {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-5-5',
    content: [{ type: 'text', text }],
    stop_reason: stop,
    usage: { input_tokens: 210, output_tokens: 60 },
  },
});

const completion = (content: string, finish = 'stop') => ({
  json: {
    choices: [{ message: { content }, finish_reason: finish }],
    usage: { prompt_tokens: 180, completion_tokens: 50 },
  },
});

const make = (send: Send, settings: Partial<NarratorSettings> = {}, clock = { now: 0 }) =>
  createNarrator({
    settings: { ...DEFAULT_SETTINGS, ...settings },
    send,
    keep: memoryKeep(),
    now: () => clock.now,
  });

describe('what is explained without being asked', () => {
  it('explains new code, failed tests and long thoughts', () => {
    expect(worth(code())).toBe(true);
    expect(worth(failed)).toBe(true);
    expect(worth({ kind: 'thought', locale: 'en', text: 'x'.repeat(200) })).toBe(true);
  });

  it('leaves the trivial behind a button', () => {
    expect(worth(code({ lines: lines(2) }))).toBe(false);
    expect(worth(code({ action: 'read' }))).toBe(false);
    expect(worth(code({ file: 'package.json' }))).toBe(false);
    expect(worth(code({ file: '.gitignore' }))).toBe(false);
    expect(worth(code({ action: 'changed', lines: [...lines(6), ...lines(1, 'add')] }))).toBe(
      false,
    );
    expect(worth({ kind: 'thought', locale: 'en', text: 'Now the tests.' })).toBe(false);
    expect(worth({ kind: 'tests', locale: 'en', cases: [{ name: 'works', status: 'pass' }] })).toBe(
      false,
    );
  });

  it('always goes ahead when the person asks for more', () => {
    expect(worth(code({ action: 'read', depth: 'deep' }))).toBe(true);
  });
});

describe('what is sent', () => {
  it('cuts long input down and puts failures first', () => {
    const long = user(code({ lines: lines(500) }));
    expect(long.split('\n').length).toBeLessThan(70);
    const tests = user(failed);
    expect(tests.indexOf('rejects an empty email')).toBeLessThan(tests.indexOf('accepts a valid'));
  });

  it('asks Claude with the light model, no thinking, low effort and a schema', async () => {
    const { calls, send } = provider(() =>
      claude('{"s":"Guarda o e-mail.","n":[{"a":1,"b":2,"t":"Recebe."}]}'),
    );
    const told = await make(send).explain(code());
    expect(told).toEqual({
      summary: 'Guarda o e-mail.',
      notes: [{ text: 'Recebe.', lines: [1, 2] }],
    });
    const { url, body } = calls[0]!;
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(body.model).toBe('claude-haiku-5-5');
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(body.output_config.effort).toBe('low');
    expect(body.output_config.format.type).toBe('json_schema');
    expect(body.max_tokens).toBeLessThanOrEqual(400);
    expect(body.system).toContain('Brazilian Portuguese');
  });

  it('uses the next model up only when asked for more', async () => {
    const { calls, send } = provider(() => claude('{"s":"More.","n":[]}'));
    await make(send).explain(code({ depth: 'deep' }));
    expect(calls[0]!.body.model).toBe('claude-sonnet-5-5');
    expect(calls[0]!.body.thinking).toEqual({ type: 'between_tools' });
    expect(calls[0]!.body.fallbacks).toBe('default');
  });

  it.each([
    ['openai', 'https://api.openai.com/v1/chat/completions', 'gpt-6-luna', 'max_completion_tokens'],
    ['xai', 'https://api.x.ai/v1/chat/completions', 'grok-4.3', 'max_completion_tokens'],
    ['deepseek', 'https://api.deepseek.com/chat/completions', 'deepseek-flash', 'max_tokens'],
    [
      'google',
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      'gemini-4-hydrogen',
      'max_completion_tokens',
    ],
  ] as const)('speaks to %s in its own terms', async (id, url, model, cap) => {
    const { calls, send } = provider(() =>
      completion('```json\n{"s":"Why.","n":[{"i":1,"t":"Checks.","w":"Got 200."}]}\n```'),
    );
    const told = await make(send, { provider: id }).explain(failed);
    expect(told?.notes[0]).toEqual({
      text: 'Checks.',
      test: 'rejects an empty email',
      why: 'Got 200.',
    });
    expect(calls[0]!.url).toBe(url);
    expect(calls[0]!.body.model).toBe(model);
    expect(calls[0]!.body[cap]).toBeGreaterThan(0);
    expect(calls[0]!.body).toMatchObject(PROVIDERS[id].quick.extra ?? {});
  });

  it('talks to a local model without a key', async () => {
    const { calls, send } = provider(() => completion('{"s":"Ok."}'));
    const narrator = make(send, {
      provider: 'local',
      quickModel: 'qwen',
      baseUrl: 'http://127.0.0.1:1234/v1',
    });
    expect((await narrator.explain({ kind: 'thought', locale: 'en', text: 'hm' }))?.summary).toBe(
      'Ok.',
    );
    expect(calls[0]!.url).toBe('http://127.0.0.1:1234/v1/chat/completions');
    expect(calls[0]!.headers.has('authorization')).toBe(false);
  });
});

describe('what comes back', () => {
  it('drops notes that point outside the code', () => {
    const told = parse(
      code({ lines: lines(3) }),
      '{"s":"x","n":[{"a":9,"b":12,"t":"gone"},{"a":2,"b":8,"t":"kept"}]}',
    );
    expect(told?.notes).toEqual([{ text: 'kept', lines: [2, 3] }]);
  });

  it('gives nothing for an answer that is not usable', () => {
    expect(parse(code(), 'Sorry, I cannot.')).toBeUndefined();
    expect(parse(code(), '{"n":[]}')).toBeUndefined();
  });

  it('treats a refusal or a cut-off answer as no explanation, and still counts the tokens', async () => {
    const { send } = provider(() => claude('', 'refusal'));
    const narrator = make(send);
    expect(await narrator.explain(code())).toBeUndefined();
    expect(narrator.state().usage.input).toBe(210);
  });
});

describe('keeping it cheap', () => {
  it('never pays twice for the same explanation, even after a restart', async () => {
    const { calls, send } = provider(() => claude('{"s":"Once.","n":[]}'));
    const keep = memoryKeep();
    const first = createNarrator({ settings: DEFAULT_SETTINGS, send, keep });
    await first.explain(code());
    const second = createNarrator({ settings: DEFAULT_SETTINGS, send, keep });
    expect((await second.explain(code()))?.summary).toBe('Once.');
    expect(calls).toHaveLength(1);
    expect(second.state().usage).toMatchObject({ calls: 1, reused: 1, input: 210, output: 60 });
  });

  it('stops unasked explanations when the day’s allowance is spent, and starts again the next day', async () => {
    const { send } = provider(() => claude('{"s":"x","n":[]}'));
    const clock = { now: Date.UTC(2026, 11, 15, 12) };
    const narrator = make(send, { dailyTokens: 250 }, clock);
    expect(narrator.wants!(code())).toBe(true);
    await narrator.explain(code());
    expect(narrator.state().spent).toBe(true);
    expect(narrator.wants!(code({ file: 'other.ts' }))).toBe(false);
    // What was already explained is free, so it is still shown.
    expect(narrator.wants!(code())).toBe(true);
    clock.now += 24 * 3_600_000;
    expect(narrator.wants!(code({ file: 'other.ts' }))).toBe(true);
  });

  it('explains nothing unasked when the person turned that off', () => {
    const { send } = provider(() => claude('{"s":"x"}'));
    expect(make(send, { unasked: false }).wants!(code())).toBe(false);
  });

  it('stops asking after a wrong key and waits after being told to slow down', async () => {
    const wrong = make(
      provider(() => ({ status: 401, json: { error: { message: 'bad key' } } })).send,
      {
        provider: 'openai',
      },
    );
    await expect(wrong.explain(failed)).rejects.toThrow('bad key');
    expect(wrong.state().trouble).toBe('key');
    expect(wrong.wants!(code())).toBe(false);

    const clock = { now: 1_000 };
    const busy = make(
      provider(() => ({ status: 429, json: { error: { message: 'slow down' } } })).send,
      { provider: 'openai' },
      clock,
    );
    await expect(busy.explain(failed)).rejects.toThrow();
    expect(busy.wants!(code())).toBe(false);
    clock.now += 61_000;
    expect(busy.wants!(code())).toBe(true);
  });

  it('sends at most two requests at a time', async () => {
    let open = 0;
    let most = 0;
    const send: Send = async () => {
      most = Math.max(most, ++open);
      await new Promise((done) => setTimeout(done, 5));
      open--;
      return new Response(JSON.stringify(completion('{"s":"x"}').json));
    };
    const narrator = make(send, { provider: 'openai' });
    await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        narrator.explain({ kind: 'thought', locale: 'en', text: `t${n}` }),
      ),
    );
    expect(most).toBe(2);
  });
});

describe('models on offer', () => {
  it('lists what a provider offers', async () => {
    const { send } = provider(() => ({
      json: { data: [{ id: 'models/gemini-4-hydrogen' }, { id: 'gemini-4-argon' }] },
    }));
    expect(await listModels(PROVIDERS.google, send)).toEqual([
      'gemini-4-hydrogen',
      'gemini-4-argon',
    ]);
  });
});
