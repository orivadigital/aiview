import { readFileSync } from 'node:fs';
import { Engine, type LineBatch } from '@aiview/engine';
import { describe, expect, it } from 'vitest';
import { identify, PiSession, pi, steps } from '../src';

const lines = readFileSync(new URL('./fixtures.jsonl', import.meta.url), 'utf8').split('\n');
const SESSION = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const FILE = `/home/me/.pi/agent/sessions/--home-me-shop--/2026-12-15T04-00-00-000Z_${SESSION}.jsonl`;

describe('Pi session', () => {
  const session = new PiSession('s1');
  const events = lines.flatMap((line) => session.feed(line));

  it('reads a session into AIView events and ignores what it does not know', () => {
    expect(events.map((event) => event.type)).toEqual([
      'session.started',
      'turn.started',
      'reasoning',
      'tool.started',
      'usage',
      'tool.finished',
      'message',
      'tool.started',
      'tool.started',
      'tool.started',
      'usage',
      'tool.finished',
      'tool.finished',
      'tool.finished',
      'tool.started',
      'usage',
      'tool.finished',
      'message',
      'usage',
      'turn.ended',
    ]);
    expect(events[0]).toMatchObject({
      source: { connector: 'pi', agent: 'Pi' },
      cwd: '/home/me/shop',
    });
    expect(events[1]).toMatchObject({ prompt: 'Add a dark mode toggle' });
  });

  it('shows each replacement of an edit as its own step, in the names the stage reads', () => {
    const started = events.filter((event) => event.type === 'tool.started');
    expect(started.map((event) => [event.callId, event.kind])).toEqual([
      ['call_1', 'read'],
      ['call_2', 'edit'],
      ['call_2#2', 'edit'],
      ['call_3', 'write'],
      ['call_4', 'execute'],
    ]);
    expect(started[1]?.input).toEqual({
      file_path: 'src/Header.tsx',
      old_string: 'return <nav />;',
      new_string: 'return <nav><ThemeToggle /></nav>;',
    });
    expect(started[3]?.input).toMatchObject({ file_path: 'src/ThemeToggle.tsx' });
    const finished = events.filter((event) => event.type === 'tool.finished');
    expect(finished.map((event) => [event.callId, event.ok, Boolean(event.output)])).toEqual([
      ['call_1', true, true],
      ['call_2', true, false],
      ['call_2#2', true, true],
      ['call_3', true, true],
      ['call_4', false, true],
    ]);
  });

  it('counts what was spent and how the turn ended', () => {
    const usage = events.filter((event) => event.type === 'usage');
    expect(usage[0]).toMatchObject({
      inputTokens: 1200,
      outputTokens: 80,
      cachedTokens: 300,
      costUsd: 0.00323,
    });
    expect(events.at(-1)).toMatchObject({ type: 'turn.ended', stop: 'completed' });
  });

  it('accepts the older single replacement', () => {
    expect(steps('edit', { path: 'a.ts', oldText: 'a', newText: 'b' })).toEqual([
      { kind: 'edit', input: { file_path: 'a.ts', old_string: 'a', new_string: 'b' } },
    ]);
  });
});

describe('Pi connector', () => {
  it('names a session after its file, on any system', () => {
    expect(identify(FILE)).toBe(SESSION);
    expect(
      identify(`C:\\Users\\me\\.pi\\agent\\sessions\\--C--shop--\\2026_${SESSION}.jsonl`),
    ).toBe(SESSION);
    expect(identify('/home/me/.pi/agent/settings.json')).toBeUndefined();
  });

  it('shows the session in the engine', async () => {
    let push: ((batch: LineBatch) => void) | undefined;
    const engine = new Engine();
    engine.use(
      pi({
        subscribe(listener) {
          push = listener;
          return () => {};
        },
      }),
    );
    await engine.start();
    push!({ file: FILE, lines, start: false } as LineBatch);
    const view = engine.view(`pi:${SESSION}`);
    expect(view).toBeDefined();
  });
});
