import { Engine, type HookCall } from '@aiview/engine';
import { describe, expect, it, vi } from 'vitest';
import { antigravity, toolInput, toolKind } from '../src';

const CONVERSATION = 'b7f3c1d2-0000-4000-8000-123456789abc';
const id = `antigravity:${CONVERSATION}`;

function setup() {
  let hooked: ((call: HookCall) => void) | undefined;
  const engine = new Engine();
  engine.use(
    antigravity({
      subscribe(listener) {
        hooked = listener;
        return () => {};
      },
      connected: () => true,
    }),
  );
  void engine.start();
  const call = (hookEventName: string, more: Record<string, unknown> = {}) => {
    const reply = vi.fn();
    hooked!({
      body: {
        hookEventName,
        conversationId: CONVERSATION,
        workspacePaths: ['/home/me/shop'],
        transcriptPath: '/home/me/.gemini/antigravity/brain/x/transcript.jsonl',
        modelName: 'gemini-4-neon',
        lastUserInput: 'Add a dark mode toggle',
        cwd: '/home/me/shop',
        ...more,
      },
      reply,
    });
    return reply;
  };
  const tool = (id: string, name: string, args: Record<string, unknown>) => ({
    toolCall: { id, name, args },
    stepIdx: 3,
  });
  return { engine, call, tool };
}

describe('Antigravity through its hooks', () => {
  it('shows a session from the hook calls alone', () => {
    const { engine, call, tool } = setup();
    expect(call('PreInvocation', { invocationNum: 1 })).toHaveBeenCalledWith();
    const write = tool('t1', 'write_file', { Path: 'src/Toggle.tsx', Content: 'export {}' });
    expect(call('PreToolUse', write)).toHaveBeenCalledWith();
    expect(call('PostToolUse', { ...write, result: 'ok' })).toHaveBeenCalledWith();
    const run = tool('t2', 'run_command', { CommandLine: 'npm test' });
    call('PreToolUse', run);
    call('PostToolUse', { ...run, result: { output: '1 failed' }, error: 'exit status 1' });
    call('Stop', { executionNum: 1, terminationReason: 'DONE', fullyIdle: true });

    expect(engine.events(id)[0]).toMatchObject({ cwd: '/home/me/shop', model: 'gemini-4-neon' });
    const types = engine.events(id).map((event) => event.type);
    expect(types).toEqual([
      'session.started',
      'turn.started',
      'tool.started',
      'tool.finished',
      'tool.started',
      'tool.finished',
      'turn.ended',
    ]);
    const events = engine.events(id);
    expect(events[1]).toMatchObject({ prompt: 'Add a dark mode toggle' });
    expect(events[2]).toMatchObject({
      kind: 'write',
      input: { file_path: 'src/Toggle.tsx', content: 'export {}' },
    });
    expect(events[4]).toMatchObject({ kind: 'execute', input: { command: 'npm test' } });
    expect(events[5]).toMatchObject({ ok: false, output: 'exit status 1' });
  });

  it('stops what is never allowed and closes the step it announced', () => {
    const { engine, call, tool } = setup();
    const reply = call('PreToolUse', tool('t1', 'run_command', { CommandLine: 'rm -rf /' }));
    expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({ decision: 'deny', reason: expect.stringContaining('AIView') }),
    );
    expect(engine.events(id).at(-1)).toMatchObject({ type: 'tool.finished', ok: false });
  });

  it('asks the person before what is hard to undo', async () => {
    const { engine, call, tool } = setup();
    const push = tool('t1', 'run_command', { CommandLine: 'git push --force origin main' });
    const reply = call('PreToolUse', push);
    expect(reply).not.toHaveBeenCalled();
    const approval = engine.view(id)!.approvals[0]!;
    await engine.command({ type: 'approve', sessionId: id, approvalId: approval.approvalId });
    expect(reply).toHaveBeenCalledWith({ decision: 'allow' });
  });

  it('holds Antigravity still while paused', async () => {
    const { engine, call, tool } = setup();
    call('PreInvocation');
    await engine.command({ type: 'pause', sessionId: id });
    const reply = call('PreToolUse', tool('t1', 'read_file', { Path: 'README.md' }));
    expect(reply).not.toHaveBeenCalled();
    await engine.command({ type: 'resume', sessionId: id });
    expect(reply).toHaveBeenCalledWith();
  });

  it('reads Antigravity’s names for tools and their fields', () => {
    expect(toolKind('edit_file')).toBe('edit');
    expect(toolKind('browser_click')).toBe('web_fetch');
    expect(toolInput('edit_file', { Path: 'a.ts', Target: 'a', Replacement: 'b' })).toEqual({
      file_path: 'a.ts',
      old_string: 'a',
      new_string: 'b',
    });
  });

  it('has no opinion on a call it cannot place', () => {
    let hooked: ((call: HookCall) => void) | undefined;
    const engine = new Engine();
    engine.use(
      antigravity({
        subscribe(listener) {
          hooked = listener;
          return () => {};
        },
        connected: () => true,
      }),
    );
    void engine.start();
    const reply = vi.fn();
    hooked!({ body: 'not an object', reply });
    expect(reply).toHaveBeenCalledWith();
  });
});
