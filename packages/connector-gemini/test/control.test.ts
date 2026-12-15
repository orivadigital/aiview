import { Engine, type HookCall } from '@aiview/engine';
import { describe, expect, it, vi } from 'vitest';
import { gemini } from '../src';

function setup() {
  let hooked: ((call: HookCall) => void) | undefined;
  const engine = new Engine();
  engine.use(
    gemini(
      { subscribe: () => () => {} },
      {
        subscribe(listener) {
          hooked = listener;
          return () => {};
        },
        connected: () => true,
      },
    ),
  );
  void engine.start();
  const call = (tool_name: string, tool_input: Record<string, unknown>) => {
    const reply = vi.fn();
    hooked!({
      body: { hook_event_name: 'BeforeTool', session_id: 's1', cwd: '/app', tool_name, tool_input },
      reply,
    });
    return reply;
  };
  return { engine, call };
}

describe('control over Gemini CLI through its BeforeTool hook', () => {
  it('has no opinion on everyday work', () => {
    const { call } = setup();
    expect(call('read_file', { file_path: '/app/README.md' })).toHaveBeenCalledWith();
  });

  it('denies in the words Gemini CLI understands', () => {
    const { call } = setup();
    const reply = call('run_shell_command', { command: 'rm -rf /' });
    expect(reply.mock.calls[0]?.[0]).toMatchObject({ decision: 'deny' });
    expect(reply.mock.calls[0]?.[0].reason).toContain('AIView');
  });

  it('asks the person first before something hard to undo, and passes on their yes', async () => {
    const { engine, call } = setup();
    const reply = call('run_shell_command', { command: 'git push --force origin main' });
    const approval = engine.view('gemini:s1')?.approvals[0];
    expect(approval).toBeDefined();
    await engine.command({
      type: 'approve',
      sessionId: 'gemini:s1',
      approvalId: approval!.approvalId,
    });
    expect(reply).toHaveBeenCalledWith({ decision: 'allow' });
  });

  it('ignores calls for other moments', () => {
    const { engine, call } = setup();
    const reply = call('', {});
    expect(reply).toHaveBeenCalledWith();
    expect(engine.list()).toEqual([]);
  });
});
