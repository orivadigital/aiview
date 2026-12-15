import { describe, expect, it, vi } from 'vitest';
import { DemoConnector, Engine, formatPhrase, LOCALES, PHRASE_KEYS } from '../src';
import { run, tool } from './helpers';

describe('engine', () => {
  it('drops a whole session once an event shows it is not the agent at work', () => {
    const engine = new Engine({
      ignore: (event) => event.type === 'turn.started' && event.prompt === 'own question',
    });
    engine.ingest('test', {
      type: 'session.started',
      sessionId: 'a',
      ts: 1,
      source: { connector: 'test', agent: 'T' },
    });
    engine.ingest('test', { type: 'turn.started', sessionId: 'a', ts: 2, prompt: 'own question' });
    engine.ingest('test', { type: 'message', sessionId: 'a', ts: 3, text: 'the answer' });
    engine.ingest('test', {
      type: 'turn.started',
      sessionId: 'b',
      ts: 4,
      prompt: 'build me a site',
    });
    expect(engine.list().map((session) => session.id)).toEqual(['test:b']);
  });
  it('drops invalid events instead of throwing', () => {
    const log = vi.fn();
    const engine = new Engine({ log });
    expect(engine.ingest('x', { type: 'tool.started', sessionId: 's' } as never)).toBeUndefined();
    expect(engine.list()).toHaveLength(0);
    expect(log).toHaveBeenCalledWith('warn', expect.stringContaining('invalid'), expect.anything());
  });

  it('tells listeners once per flush, however many events arrived', () => {
    const { engine, id } = run([]);
    const listener = vi.fn();
    engine.subscribe(listener);
    for (const event of [
      ...tool('Read', 'read', { file_path: 'a' }),
      ...tool('Edit', 'edit', { file_path: 'a' }),
    ]) {
      engine.ingest('test', { ...event, sessionId: 's', ts: 5000 } as never);
    }
    engine.flush();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]![0].changed).toEqual([id]);
  });

  it('sends only the beats that changed', () => {
    const { engine, id, view } = run([
      ...tool('Edit', 'edit', { file_path: 'a' }),
      ...tool('Edit', 'edit', { file_path: 'b' }),
    ]);
    const seq = view.lastSeq;
    engine.ingest('test', { type: 'message', text: 'hi', sessionId: 's', ts: 9000 });
    const delta = engine.delta(id, seq)!;
    expect(delta.beats).toHaveLength(1);
    expect(delta.beatCount).toBe(3);
    expect(delta.view.lastSeq).toBe(seq + 1);
  });

  it('refuses commands the connector cannot carry out', async () => {
    const { engine, id } = run([]);
    expect(await engine.command({ type: 'pause', sessionId: id })).toEqual({
      ok: false,
      error: 'unsupported',
    });
    expect(await engine.command({ type: 'pause', sessionId: 'nope' })).toEqual({
      ok: false,
      error: 'unknown_session',
    });
  });
});

describe('demo connector', () => {
  it('plays to the approval, waits, and finishes once you decide', async () => {
    vi.useFakeTimers();
    const engine = new Engine();
    engine.use(new DemoConnector({ speed: 1000 }));
    await engine.start();
    await vi.advanceTimersByTimeAsync(5000);

    const id = 'demo:bloom-shop';
    const waiting = engine.view(id)!;
    expect(waiting.status).toBe('needs_you');
    expect(waiting.approvals[0]!.phrase.key).toBe('run.git.push');
    expect(
      engine
        .list()
        .map((s) => s.source.agent)
        .sort(),
    ).toEqual(['Claude Code', 'Codex', 'Grok Build']);

    const blocked = engine.view('demo:assets-cleanup')!.beats.find((b) => b.status === 'blocked');
    expect(blocked?.risk.tier).toBe(4);

    const result = await engine.command({
      type: 'approve',
      sessionId: id,
      approvalId: waiting.approvals[0]!.approvalId,
    });
    expect(result.ok).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    const done = engine.view(id)!;
    expect(done.status).toBe('idle');
    expect(done.stop).toBe('completed');
    expect(done.usage.costUsd).toBeGreaterThan(0);
    await engine.stop();
    vi.useRealTimers();
  });
});

describe('phrases', () => {
  it('has every phrase in every language', () => {
    for (const locale of LOCALES) {
      for (const key of PHRASE_KEYS) {
        const text = formatPhrase(
          {
            key,
            params: {
              file: 'F',
              count: 2,
              query: 'Q',
              site: 'S',
              task: 'T',
              server: 'M',
              tool: 'U',
            },
          },
          locale,
        );
        expect(text, `${locale} ${key}`).not.toBe(key);
        expect(text).not.toMatch(/[{}]/);
      }
    }
  });

  it('speaks in the present while something is happening', () => {
    const phrase = { key: 'edit.file', params: { file: 'form.tsx' } };
    expect(formatPhrase(phrase, 'en', 'now')).toBe('Editing form.tsx');
    expect(formatPhrase(phrase, 'en', 'done')).toBe('Edited form.tsx');
    expect(formatPhrase(phrase, 'pt-BR', 'now')).toBe('Editando form.tsx');
  });

  it('falls back gracefully for phrases it does not know', () => {
    expect(formatPhrase({ key: 'notice.brand_new' }, 'en')).toBe('Notice');
    expect(formatPhrase({ key: 'totally.unknown' }, 'en')).toBe('totally.unknown');
  });
});
