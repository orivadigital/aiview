import { readFileSync } from 'node:fs';
import { Engine, type LineBatch } from '@aiview/engine';
import { describe, expect, it } from 'vitest';
import { CodexRollout, codex, identify, readPatch } from '../src';

const lines = readFileSync(new URL('./fixtures.jsonl', import.meta.url), 'utf8').split('\n');

describe('Codex rollout', () => {
  const rollout = new CodexRollout('s1');
  const events = lines.flatMap((line) => rollout.feed(line));

  it('reads a session into AIView events and ignores what it does not know', () => {
    expect(events.map((event) => event.type)).toEqual([
      'session.started',
      'turn.started',
      'reasoning',
      'tool.started',
      'tool.finished',
      'usage',
      'tool.started',
      'tool.started',
      'tool.started',
      'tool.finished',
      'tool.finished',
      'tool.finished',
      'tool.started',
      'tool.finished',
      'tool.started',
      'tool.finished',
      'tool.started',
      'tool.finished',
      'message',
      'turn.ended',
    ]);
  });

  it('takes the prompt as the person typed it, without what Codex adds', () => {
    const prompts = events.filter((event) => event.type === 'turn.started');
    expect(prompts).toMatchObject([{ prompt: 'Add a dark mode toggle' }]);
    expect(events.filter((event) => event.type === 'message')).toHaveLength(1);
  });

  it('shows the command, not the shell around it', () => {
    const run = events.find((event) => event.type === 'tool.started');
    expect(run).toMatchObject({ kind: 'execute', input: { command: 'rg -n theme src' } });
  });

  it('counts tokens once per count', () => {
    expect(events.filter((event) => event.type === 'usage')).toMatchObject([
      { inputTokens: 400, cachedTokens: 800, outputTokens: 60 },
    ]);
  });

  it('knows a failed command by its exit code', () => {
    const tests = events.filter((event) => event.type === 'tool.finished').at(-1);
    expect(tests).toMatchObject({ ok: false });
  });

  it('turns one patch into a step per file', () => {
    expect(readPatch('*** Begin Patch\n*** Add File: a.ts\n+x\n+y\n*** End Patch')).toEqual([
      { action: 'add', path: 'a.ts', content: 'x\ny' },
    ]);
    const patched = events.filter(
      (event) => event.type === 'tool.started' && event.name === 'apply_patch',
    );
    expect(patched).toMatchObject([
      { kind: 'edit', input: { file_path: 'src/theme.ts' } },
      { kind: 'write', input: { file_path: 'src/Toggle.tsx' } },
      { kind: 'delete', input: { file_path: 'src/old-theme.css' } },
    ]);
  });
});

describe('Codex in the engine', () => {
  it('becomes scenes a person can follow', () => {
    let push: ((batch: LineBatch) => void) | undefined;
    const engine = new Engine();
    engine.use(
      codex({
        subscribe(listener) {
          push = listener;
          return () => {};
        },
      }),
    );
    void engine.start();
    const file =
      '/home/me/.codex/sessions/2026/12/15/rollout-2026-12-15T04-00-00-0199a8f2-1111-7222-8333-444455556666.jsonl';
    expect(identify(file)).toBe('0199a8f2-1111-7222-8333-444455556666');
    push!({ file, lines, start: true });

    const view = engine.view('codex:0199a8f2-1111-7222-8333-444455556666')!;
    expect(view).toMatchObject({ title: 'shop', model: 'gpt-6.2-sol', status: 'idle' });
    expect(view.source.agent).toBe('Codex');
    const scenes = view.beats.flatMap((beat) => (beat.scene ? [beat.scene.type] : []));
    expect(scenes).toEqual(expect.arrayContaining(['code', 'plan', 'browser', 'tests']));
    const tests = view.beats.find((beat) => beat.scene?.type === 'tests')!.scene;
    expect(tests).toMatchObject({ passed: 1, failed: 1 });
    // Deleting a file is hard to undo, and is graded so.
    expect(view.beats.find((beat) => beat.raw?.toolKind === 'delete')!.risk.tier).toBe(3);
  });
});
