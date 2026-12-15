import { describe, expect, it } from 'vitest';
import { SessionBuilder, STUCK_AFTER } from '../src';
import { run, tool } from './helpers';

describe('session view', () => {
  it('names the session after its folder and starts idle', () => {
    const { view } = run([]);
    expect(view.title).toBe('app');
    expect(view.status).toBe('idle');
    expect(view.source.agent).toBe('Test Agent');
  });

  it('turns a prompt into a checkpoint and a beat from you', () => {
    const { view } = run([{ type: 'turn.started', prompt: 'Add a signup form' }]);
    expect(view.checkpoints).toHaveLength(1);
    expect(view.checkpoints[0]!.label).toBe('Add a signup form');
    expect(view.beats[0]).toMatchObject({ actor: 'you', text: 'Add a signup form' });
    expect(view.status).toBe('working');
  });

  it('describes an edit in plain words, with the file as a fact', () => {
    const { view } = run(tool('Edit', 'edit', { file_path: '/work/app/src/form.tsx' }));
    const beat = view.beats.at(-1)!;
    expect(beat.phrase).toEqual({ key: 'edit.file', params: { file: 'form.tsx' } });
    expect(beat.facts).toEqual([{ label: 'file', value: 'src/form.tsx' }]);
    expect(beat.status).toBe('ok');
    expect(beat.kind).toBe('editing');
  });

  it('merges consecutive reads into one beat', () => {
    const { view } = run([
      ...tool('Read', 'read', { file_path: '/work/app/a.ts' }),
      ...tool('Read', 'read', { file_path: '/work/app/b.ts' }),
      ...tool('Read', 'read', { file_path: '/work/app/c.ts' }),
      ...tool('Edit', 'edit', { file_path: '/work/app/a.ts' }),
    ]);
    expect(view.beats).toHaveLength(2);
    expect(view.beats[0]).toMatchObject({
      count: 3,
      phrase: { key: 'read.files', params: { count: 3 } },
      status: 'ok',
    });
    expect(view.beats[0]!.facts.map((f) => f.value)).toEqual(['a.ts', 'b.ts', 'c.ts']);
  });

  it('keeps a merged beat running until every call in it has finished', () => {
    const { view } = run([
      {
        type: 'tool.started',
        callId: 'x1',
        name: 'Read',
        kind: 'read',
        input: { file_path: 'a.ts' },
      },
      {
        type: 'tool.started',
        callId: 'x2',
        name: 'Read',
        kind: 'read',
        input: { file_path: 'b.ts' },
      },
      { type: 'tool.finished', callId: 'x1', ok: true },
    ]);
    expect(view.beats).toHaveLength(1);
    expect(view.beats[0]!.status).toBe('running');
  });

  it('marks a failed command as failed and keeps its output for engineers', () => {
    const { view } = run(
      tool('Bash', 'execute', { command: 'pnpm test' }, { ok: false, output: '1 failed' }),
    );
    expect(view.beats[0]).toMatchObject({ status: 'failed', phrase: { key: 'run.tests' } });
    expect(view.beats[0]!.raw?.output).toBe('1 failed');
  });

  it('waits for you on an approval, then continues in the same beat', () => {
    const before = run([
      {
        type: 'approval.requested',
        approvalId: 'a1',
        callId: 'p1',
        name: 'Bash',
        kind: 'execute',
        input: { command: 'git push origin main' },
      },
    ]);
    expect(before.view.status).toBe('needs_you');
    expect(before.view.approvals[0]!.risk).toEqual({ tier: 2, reasons: ['pushes_code'] });
    expect(before.view.beats[0]!.status).toBe('waiting');

    const after = run([
      {
        type: 'approval.requested',
        approvalId: 'a1',
        callId: 'p1',
        name: 'Bash',
        kind: 'execute',
        input: { command: 'git push origin main' },
      },
      { type: 'approval.resolved', approvalId: 'a1', decision: 'approved', by: 'user' },
      {
        type: 'tool.started',
        callId: 'p1',
        name: 'Bash',
        kind: 'execute',
        input: { command: 'git push origin main' },
      },
      { type: 'tool.finished', callId: 'p1', ok: true },
    ]);
    expect(after.view.approvals).toHaveLength(0);
    expect(after.view.beats).toHaveLength(1);
    expect(after.view.beats[0]!.status).toBe('ok');
    expect(after.view.status).toBe('working');
  });

  it('shows a denied action as blocked', () => {
    const { view } = run([
      {
        type: 'approval.requested',
        approvalId: 'a1',
        name: 'Bash',
        kind: 'execute',
        input: { command: 'rm -rf ~/' },
      },
      { type: 'approval.resolved', approvalId: 'a1', decision: 'denied', by: 'policy' },
    ]);
    expect(view.beats[0]).toMatchObject({ status: 'blocked', risk: { tier: 4 } });
  });

  it('notices a loop after the same step gives the same result repeatedly', () => {
    const same = () =>
      tool('Bash', 'execute', { command: 'pnpm build' }, { ok: false, output: 'error TS2304' });
    const events = [{ type: 'turn.started' as const, prompt: 'fix the build' }];
    for (let i = 0; i < STUCK_AFTER; i++) events.push(...(same() as never[]));
    const { view } = run(events);
    expect(view.status).toBe('stuck');
    expect(view.beats.at(-1)!.phrase.key).toBe('notice.stuck');
  });

  it('judges depth from what was done, not from what was said', () => {
    const shallow = run([
      { type: 'turn.started', prompt: 'x' },
      { type: 'reasoning', text: 'A very long and impressive chain of thought. '.repeat(50) },
      { type: 'turn.ended', stop: 'completed' },
    ]);
    expect(shallow.view.depth).toBe('shallow');

    const deep = run([
      { type: 'turn.started', prompt: 'x' },
      ...tool('Read', 'read', { file_path: 'a.ts' }),
      ...tool('Edit', 'edit', { file_path: 'a.ts' }),
      ...tool('Bash', 'execute', { command: 'pnpm test' }),
      { type: 'turn.ended', stop: 'completed' },
    ]);
    expect(deep.view.depth).toBe('deep');
    expect(deep.view.status).toBe('idle');
  });

  it('adds up usage', () => {
    const { view } = run([
      { type: 'usage', inputTokens: 100, outputTokens: 10, costUsd: 0.01 },
      { type: 'usage', inputTokens: 50, outputTokens: 5, cachedTokens: 20, costUsd: 0.02 },
    ]);
    expect(view.usage).toEqual({
      inputTokens: 150,
      outputTokens: 15,
      cachedTokens: 20,
      costUsd: 0.03,
    });
  });

  it('is a pure function of the log: replaying gives the same view', () => {
    const { engine, view, id } = run([
      { type: 'turn.started', prompt: 'do it' },
      ...tool('Read', 'read', { file_path: 'a.ts' }),
      ...tool('Read', 'read', { file_path: 'b.ts' }),
      ...tool('Bash', 'execute', { command: 'pnpm test' }, { ok: false, output: 'boom' }),
      { type: 'message', text: 'done' },
      { type: 'turn.ended', stop: 'completed' },
    ]);
    const replayed = SessionBuilder.replay(id, engine.events(id)).snapshot();
    expect(replayed).toEqual(view);
  });

  it('can show the session as it was at an earlier moment', () => {
    const { engine, id } = run([
      { type: 'turn.started', prompt: 'first' },
      ...tool('Edit', 'edit', { file_path: 'a.ts' }),
      { type: 'turn.ended', stop: 'completed' },
      { type: 'turn.started', prompt: 'second' },
      ...tool('Edit', 'edit', { file_path: 'b.ts' }),
    ]);
    const now = engine.view(id)!;
    const second = now.checkpoints[1]!;
    const past = engine.view(id, second.seq - 1)!;
    expect(now.checkpoints).toHaveLength(2);
    expect(past.checkpoints).toHaveLength(1);
    expect(past.status).toBe('idle');
    expect(past.beats.length).toBeLessThan(now.beats.length);
  });
});
