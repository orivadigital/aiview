import { readFileSync } from 'node:fs';
import { Engine, type LineBatch } from '@aiview/engine';
import { describe, expect, it } from 'vitest';
import { AcpLog, grokBuild, identifyGrok } from '../src';

const lines = readFileSync(new URL('./updates.jsonl', import.meta.url), 'utf8').split('\n');
const source = { connector: 'acp', agent: 'Agent' };

describe('ACP session', () => {
  const log = new AcpLog('s', source);
  const events = lines.flatMap((line) => log.feed(line));

  it('gathers the small pieces into whole things', () => {
    expect(events.map((event) => event.type)).toEqual([
      'session.started',
      'turn.started',
      'reasoning',
      'tool.started',
      'tool.finished',
      'tool.started',
      'tool.finished',
      'tool.started',
      'tool.finished',
      'tool.started',
      'tool.progress',
      'tool.finished',
      'message',
      'usage',
      'turn.ended',
    ]);
    expect(events[1]).toMatchObject({ prompt: 'Why is checkout slow?' });
    expect(events[2]).toMatchObject({
      text: 'The cart query runs once per item. That is the likely cause.',
    });
    expect(events.at(-3)).toMatchObject({ text: 'Checkout now asks for all prices at once.' });
  });

  it('reads a change as what was there and what is there now', () => {
    const edit = events.filter((event) => event.type === 'tool.started')[2];
    expect(edit).toMatchObject({
      kind: 'edit',
      input: { file_path: '/home/me/shop/src/cart.ts', new_string: 'await db.prices(cart)' },
    });
  });

  it('sends only the new part of output that grows', () => {
    expect(events.find((event) => event.type === 'tool.progress')).toMatchObject({
      output: ' ✓ prices the cart\n',
    });
  });

  it('follows a question and its answer over JSON-RPC', () => {
    const live = new AcpLog('live', source);
    const out = [
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'session/prompt',
        params: { sessionId: 'live', prompt: [{ type: 'text', text: 'Clean up' }] },
      },
      {
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'x',
            title: 'rm -rf build',
            kind: 'execute',
            status: 'pending',
            rawInput: { command: 'rm -rf build' },
          },
        },
      },
      {
        jsonrpc: '2.0',
        id: 7,
        method: 'session/request_permission',
        params: {
          toolCall: { toolCallId: 'x' },
          options: [
            { optionId: 'a', name: 'Allow', kind: 'allow_once' },
            { optionId: 'r', name: 'Reject', kind: 'reject_once' },
          ],
        },
      },
      { jsonrpc: '2.0', id: 7, result: { outcome: { outcome: 'selected', optionId: 'r' } } },
      {
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          update: { sessionUpdate: 'tool_call_update', toolCallId: 'x', status: 'failed' },
        },
      },
      { jsonrpc: '2.0', id: 1, result: { stopReason: 'cancelled' } },
    ].flatMap((message) => live.message(message));
    expect(out.map((event) => event.type)).toEqual([
      'session.started',
      'turn.started',
      'tool.started',
      'approval.requested',
      'approval.resolved',
      'tool.finished',
      'turn.ended',
    ]);
    expect(out[3]).toMatchObject({
      callId: 'x',
      kind: 'execute',
      input: { command: 'rm -rf build' },
    });
    expect(out[4]).toMatchObject({ decision: 'denied' });
    expect(out.at(-1)).toMatchObject({ stop: 'interrupted' });
  });
});

describe('Grok Build in the engine', () => {
  it('finds the session and its folder in the path', () => {
    expect(
      identifyGrok('/home/me/.grok/sessions/%2Fhome%2Fme%2Fshop/0199-aa/updates.jsonl'),
    ).toEqual({ sessionId: '0199-aa', cwd: '/home/me/shop' });
    expect(identifyGrok('/home/me/.grok/sessions/x/y/summary.json')).toBeUndefined();
  });

  it('becomes scenes a person can follow', () => {
    let push: ((batch: LineBatch) => void) | undefined;
    const engine = new Engine();
    engine.use(
      grokBuild({
        subscribe(listener) {
          push = listener;
          return () => {};
        },
      }),
    );
    void engine.start();
    push!({
      file: '/home/me/.grok/sessions/%2Fhome%2Fme%2Fshop/0199-aa/updates.jsonl',
      lines,
      start: true,
    });
    const view = engine.view('grok:0199-aa')!;
    expect(view).toMatchObject({ title: 'shop', status: 'idle' });
    expect(view.source.agent).toBe('Grok Build');
    const scenes = view.beats.flatMap((beat) => (beat.scene ? [beat.scene.type] : []));
    expect(scenes).toEqual(expect.arrayContaining(['code', 'plan', 'tests']));
    expect(view.beats.find((beat) => beat.scene?.type === 'tests')!.scene).toMatchObject({
      passed: 2,
    });
  });
});
