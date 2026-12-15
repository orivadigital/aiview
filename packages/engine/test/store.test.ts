import type { AgentEvent, AgentEventInput } from '@aiview/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, type SessionStore } from '../src';

/** A store that keeps logs in memory, the way a shell would keep them in files. */
function memoryStore() {
  const logs = new Map<string, AgentEvent[]>();
  const store: SessionStore = {
    append: (id, events) => void logs.set(id, [...(logs.get(id) ?? []), ...events]),
    reset: (id) => void logs.delete(id),
  };
  return { logs, store };
}

const at = (type: string, rest: object = {}, ts = 1_000) =>
  ({ type, sessionId: 's1', ts, ...rest }) as AgentEventInput;

const story: AgentEventInput[] = [
  at('session.started', { source: { connector: 'test', agent: 'Agent' }, cwd: '/app' }),
  at('turn.started', { prompt: 'add a newsletter' }),
  at('tool.started', {
    callId: 'c1',
    name: 'Write',
    kind: 'write',
    input: { file_path: '/app/a.ts', content: 'x' },
  }),
  at('tool.finished', { callId: 'c1', ok: true }),
  at('approval.requested', {
    approvalId: 'a1',
    name: 'Bash',
    kind: 'execute',
    input: { command: 'npm publish' },
  }),
];

function firstRun() {
  const { logs, store } = memoryStore();
  const engine = new Engine({ store });
  for (const event of story) engine.ingest('test', event);
  engine.flush();
  return { logs, store, before: engine.view('test:s1')! };
}

describe('sessions between runs', () => {
  it('saves every event once, in order', () => {
    const { logs } = firstRun();
    expect(logs.get('test:s1')!.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5]);
  });

  it('brings a session back as it was, at rest', () => {
    const { logs, store, before } = firstRun();
    expect(before.status).toBe('needs_you');

    const engine = new Engine({ store });
    engine.restore('test', logs.get('test:s1')!);
    const after = engine.view('test:s1')!;
    expect(after.title).toBe(before.title);
    expect(after.beats.map((beat) => beat.phrase.key)).toEqual(
      before.beats.map((beat) => beat.phrase.key),
    );
    // Nobody is waiting for an answer that can no longer be given.
    expect(after.approvals).toHaveLength(0);
    expect(after.status).toBe('idle');
    expect(after.beats.some((beat) => beat.status === 'running')).toBe(false);
  });

  it('carries on after a restored session when the agent does more', () => {
    const { logs, store } = firstRun();
    const engine = new Engine({ store });
    engine.restore('test', logs.get('test:s1')!);
    const beats = engine.view('test:s1')!.beats.length;
    engine.ingest('test', at('turn.started', { prompt: 'now the tests' }, 2_000));
    engine.flush();
    expect(engine.view('test:s1')!.beats.length).toBe(beats + 1);
    const seqs = logs.get('test:s1')!.map((event) => event.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
  });

  it('replaces what it remembered when the agent’s own records are read again from the top', () => {
    const { logs, store, before } = firstRun();
    const engine = new Engine({ store });
    engine.restore('test', logs.get('test:s1')!);
    const [started, ...rest] = story;
    engine.ingest('test', { ...started, fresh: true } as AgentEventInput);
    for (const event of rest) engine.ingest('test', event);
    engine.flush();
    // The same story once, not twice.
    expect(engine.view('test:s1')!.beats).toHaveLength(before.beats.length);
    expect(logs.get('test:s1')!).toHaveLength(story.length);
  });

  it('ignores a log that belongs to another connector or is already open', () => {
    const { logs, store } = firstRun();
    const engine = new Engine({ store });
    engine.restore('other', logs.get('test:s1')!);
    expect(engine.list()).toHaveLength(0);
    engine.restore('test', logs.get('test:s1')!);
    engine.restore('test', logs.get('test:s1')!);
    expect(engine.list()).toHaveLength(1);
  });
});
