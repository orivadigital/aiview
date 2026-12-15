import type { NarrationRequest } from '@aiview/engine';
import { describe, expect, it } from 'vitest';
import {
  createNarrator,
  DEFAULT_SETTINGS,
  isOwnQuestion,
  LOGIN_IDS,
  type NarratorSettings,
  ProviderError,
  type Ran,
  type Run,
  readRan,
  system,
} from '../src';

const request: NarrationRequest = {
  kind: 'code',
  locale: 'pt-BR',
  file: 'app/page.tsx',
  language: 'typescript',
  action: 'created',
  lines: Array.from({ length: 8 }, (_, index) => ({ text: `const value${index} = ${index};` })),
};

const never = async () => {
  throw new Error('no request should go over the network');
};

/** An agent app that prints the same thing every time and remembers what it was asked. */
function app(ran: Partial<Ran> | Error) {
  const asked: { app: string; system: string; prompt: string; model?: string }[] = [];
  const run: Run = async (name, question) => {
    asked.push({ app: name, ...question });
    if (ran instanceof Error) throw ran;
    return { code: 0, stdout: '', stderr: '', ...ran };
  };
  return { asked, run };
}

const narrator = (settings: Partial<NarratorSettings>, run: Run) =>
  createNarrator({ settings: { ...DEFAULT_SETTINGS, ...settings }, send: never, run });

const answer = JSON.stringify({ s: 'Cria a página inicial.', n: [] });

describe('explanations through an app the person is signed in to', () => {
  it('offers the four apps, and none of them needs a key or an address', () => {
    expect(LOGIN_IDS).toEqual(['claude-code', 'codex', 'gemini-cli', 'antigravity']);
  });

  it('asks Claude with its light model and reads the answer and what it cost', async () => {
    const claude = app({
      stdout: JSON.stringify({
        type: 'result',
        is_error: false,
        result: answer,
        usage: { input_tokens: 40, cache_read_input_tokens: 300, output_tokens: 25 },
      }),
    });
    const made = narrator({ provider: 'claude-code' }, claude.run);
    const narration = await made.explain(request);
    expect(narration?.summary).toBe('Cria a página inicial.');
    expect(claude.asked[0]).toMatchObject({ app: 'claude-code', model: 'haiku' });
    expect(claude.asked[0]?.system).toBe(system('pt-BR'));
    expect(made.state().usage).toMatchObject({ input: 340, output: 25, calls: 1 });
  });

  it('lets Codex use the model of the plan, and guesses the cost it does not report', async () => {
    const codex = app({ stdout: `${answer}\n` });
    const made = narrator({ provider: 'codex' }, codex.run);
    expect((await made.explain(request))?.summary).toBe('Cria a página inicial.');
    expect(codex.asked[0]?.model).toBeUndefined();
    const usage = made.state().usage;
    expect(usage.input).toBeGreaterThan(50);
    expect(usage.output).toBeGreaterThan(5);
  });

  it('reads the answer Gemini and Antigravity put under "response"', () => {
    const ran = { code: 0, stderr: '', stdout: JSON.stringify({ response: answer, stats: {} }) };
    expect(readRan(ran, 'question').text).toBe(answer);
    const agy = JSON.stringify({
      status: 'ok',
      response: answer,
      usage: { input_tokens: 10, output_tokens: 4, thinking_tokens: 6 },
    });
    expect(readRan({ ...ran, stdout: agy }, '')).toEqual({ text: answer, input: 10, output: 10 });
  });

  it('tells a person to sign in again when the app says it is signed out', async () => {
    // What Claude Code 2.1 prints when it has no login: exit code 1 and the reason under "result".
    const out = app({
      code: 1,
      stdout: JSON.stringify({
        type: 'result',
        is_error: true,
        result: "Authentication error · Claude Code isn't signed in",
      }),
    });
    const made = narrator({ provider: 'claude-code' }, out.run);
    await expect(made.explain(request)).rejects.toBeInstanceOf(ProviderError);
    expect(made.state().trouble).toBe('login');
    // It will not fix itself, so nothing more is asked unprompted.
    expect(made.wants({ ...request, file: 'other.ts' })).toBe(false);
  });

  it('says so when the app is not installed, or is out of its allowance', async () => {
    const gone = narrator(
      { provider: 'codex' },
      app(new ProviderError(0, 'missing', 'missing')).run,
    );
    await expect(gone.explain(request)).rejects.toThrow();
    expect(gone.state().trouble).toBe('missing');

    const limited = narrator(
      { provider: 'gemini-cli' },
      app({ code: 1, stderr: 'Error: quota exceeded for today' }).run,
    );
    await expect(limited.explain(request)).rejects.toThrow();
    expect(limited.state().trouble).toBe('slow_down');
  });

  it('knows its own question when it comes back as a session of that app', () => {
    expect(isOwnQuestion(`${system('de')}\n\nFile: app/page.tsx`)).toBe(true);
    expect(
      isOwnQuestion(
        '  You explain to someone who cannot read code what an AI coding agent just did. Write',
      ),
    ).toBe(true);
    expect(isOwnQuestion('Explain this code to me')).toBe(false);
  });
});
