import { readFileSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Engine } from '@aiview/engine';
import { describe, expect, it } from 'vitest';
import { ClaudeCodeTranscript, claudeCode, identify, type LineBatch, toolKind } from '../src';
import { watchTranscripts } from '../src/node';

const fixture = readFileSync(new URL('./fixtures/session.jsonl', import.meta.url), 'utf8').split(
  '\n',
);

describe('Claude Code transcript', () => {
  const transcript = new ClaudeCodeTranscript('abc');
  const events = fixture.flatMap((line) => transcript.feed(line));
  const types = events.map((event) => event.type);

  it('reads a session into AIView events and ignores what it does not know', () => {
    expect(types).toEqual([
      'session.started',
      'turn.started',
      'reasoning',
      'usage',
      'tool.started',
      'tool.finished',
      'tool.started',
      'usage',
      'tool.finished',
      'notice',
      'tool.started',
      'message',
      'usage',
      'turn.ended',
    ]);
  });

  it('does not mistake slash commands for prompts', () => {
    const prompts = events.filter((event) => event.type === 'turn.started');
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toMatchObject({ prompt: 'Add a dark mode toggle' });
  });

  it('counts usage once per message even when it is repeated on every line', () => {
    const usage = events.filter((event) => event.type === 'usage');
    expect(usage[0]).toMatchObject({ inputTokens: 1300, outputTokens: 40, cachedTokens: 800 });
    expect(usage).toHaveLength(3);
  });

  it('reports failures and keeps the output', () => {
    const finished = events.filter((event) => event.type === 'tool.finished');
    expect(finished[1]).toMatchObject({ callId: 'toolu_2', ok: false, output: '1 failed' });
  });

  it('uses the time the agent recorded', () => {
    expect(events[1]!.ts).toBe(Date.parse('2026-12-01T10:00:01.000Z'));
  });

  it('gives the engine a view a person can read', () => {
    const engine = new Engine();
    for (const event of events) engine.ingest('claude-code', event);
    const view = engine.view('claude-code:abc')!;
    expect(view.title).toBe('shop');
    expect(view.source.agent).toBe('Claude Code');
    expect(view.status).toBe('idle');
    expect(view.beats.map((beat) => beat.phrase.key)).toEqual([
      'you.asked',
      'think',
      'read.file',
      'run.tests',
      'notice.compacted',
      'mcp.use',
      'say.message',
    ]);
    expect(view.beats[3]!.status).toBe('failed');
    expect(view.beats[5]!.risk.tier).toBe(2);
  });
});

describe('tool names', () => {
  it('maps onto AIView kinds', () => {
    expect(toolKind('Bash')).toBe('execute');
    expect(toolKind('MultiEdit')).toBe('edit');
    expect(toolKind('mcp__linear__list_issues')).toBe('mcp');
    expect(toolKind('SomethingNew')).toBe('other');
  });
});

describe('files', () => {
  it('finds the session and subagent in a path, on any OS', () => {
    expect(identify('/home/me/.claude/projects/-home-me-app/8f3c.jsonl')).toEqual({
      sessionId: '8f3c',
    });
    expect(identify('C:\\Users\\me\\.claude\\projects\\app\\8f3c.jsonl')).toEqual({
      sessionId: '8f3c',
    });
    expect(identify('/p/app/8f3c/subagents/agent-a1.jsonl')).toEqual({
      sessionId: '8f3c',
      agentId: 'a1',
    });
  });

  it('follows a transcript as it grows, including a line written in two parts', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aiview-'));
    const dir = join(root, '-Users-me-shop');
    await mkdir(dir);
    const file = join(dir, 'abc.jsonl');
    await writeFile(file, `${fixture[2]}\n`);

    const batches: LineBatch[] = [];
    const engine = new Engine();
    const feed = watchTranscripts({ root, pollMs: 20 });
    engine.use(
      claudeCode({
        subscribe: (listener) =>
          feed.subscribe((batch) => {
            batches.push(batch);
            listener(batch);
          }),
      }),
    );
    await engine.start();
    await wait(() => engine.list().length === 1);

    const next = fixture[4]!;
    await appendFile(file, next.slice(0, 50));
    await new Promise((resolve) => setTimeout(resolve, 60));
    await appendFile(file, `${next.slice(50)}\n`);
    await wait(() => engine.view('claude-code:abc')!.beats.length === 2);

    expect(engine.view('claude-code:abc')!.beats[1]!.phrase).toEqual({
      key: 'read.file',
      params: { file: 'theme.ts' },
    });
    expect(batches.every((batch) => batch.lines.every((line) => line.endsWith('}')))).toBe(true);
    await engine.stop();
  });
});

async function wait(until: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!until()) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}
