import { Engine } from '@aiview/engine';
import { describe, expect, it, vi } from 'vitest';
import { claudeCode, type HookCall, type LineBatch } from '../src';

/** An engine watching Claude Code, with hooks that this test calls by hand. */
function setup(options: { connected?: boolean; askBeforeRisky?: boolean; holdMs?: number } = {}) {
  let lines: ((batch: LineBatch) => void) | undefined;
  let hooked: ((call: HookCall) => void) | undefined;
  const engine = new Engine();
  engine.use(
    claudeCode(
      {
        subscribe(listener) {
          lines = listener;
          return () => {};
        },
      },
      {
        subscribe(listener) {
          hooked = listener;
          return () => {};
        },
        connected: () => options.connected ?? true,
      },
      options,
    ),
  );
  void engine.start();
  const file = '/home/me/.claude/projects/-app/s1.jsonl';
  const write = (...entries: object[]) =>
    lines!({ file, lines: entries.map((entry) => JSON.stringify(entry)) });
  write({ type: 'user', sessionId: 's1', cwd: '/app', message: { role: 'user', content: 'go' } });

  const hook = (event: string, tool: string, input: object, id = 'toolu_1') => {
    const reply = vi.fn();
    hooked!({
      body: {
        hook_event_name: event,
        session_id: 's1',
        cwd: '/app',
        tool_name: tool,
        tool_input: input,
        tool_use_id: id,
      },
      reply,
    });
    return reply;
  };
  const view = () => engine.view('claude-code:s1')!;
  return { engine, hook, view, write };
}

describe('control over Claude Code', () => {
  it('only watches until the person connects the hooks', () => {
    expect(setup({ connected: false }).view().capabilities.approve).toBe(false);
    expect(setup().view().capabilities).toMatchObject({ approve: true, pause: true });
  });

  it('has no opinion about ordinary actions', () => {
    const { hook, view } = setup();
    const reply = hook('PreToolUse', 'Read', { file_path: '/app/a.ts' });
    expect(reply).toHaveBeenCalledWith();
    expect(view().approvals).toHaveLength(0);
  });

  it('lets the person answer Claude Code’s permission question from here', async () => {
    const { engine, hook, view } = setup();
    const reply = hook('PermissionRequest', 'Bash', { command: 'npm install left-pad' });
    expect(reply).not.toHaveBeenCalled();
    expect(view().status).toBe('needs_you');
    const [approval] = view().approvals;
    await engine.command({
      type: 'approve',
      sessionId: view().id,
      approvalId: approval!.approvalId,
    });
    expect(reply).toHaveBeenCalledWith({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } },
    });
    expect(view().approvals).toHaveLength(0);
  });

  it('tells Claude Code why when the person says no', async () => {
    const { engine, hook, view } = setup();
    const reply = hook('PermissionRequest', 'Bash', { command: 'npm publish' });
    await engine.command({
      type: 'deny',
      sessionId: view().id,
      approvalId: view().approvals[0]!.approvalId,
    });
    const output = reply.mock.calls[0]![0];
    expect(output.hookSpecificOutput.decision.behavior).toBe('deny');
    expect(output.hookSpecificOutput.decision.message).toMatch(/said no/);
    expect(view().beats.at(-1)!.status).toBe('blocked');
  });

  it('stops what must never happen, without asking', () => {
    const { hook, view } = setup();
    const reply = hook('PreToolUse', 'Read', { file_path: '/app/.env' });
    const output = reply.mock.calls[0]![0];
    expect(output.hookSpecificOutput.permissionDecision).toBe('deny');
    expect(output.hookSpecificOutput.permissionDecisionReason).toMatch(/Stopped by AIView/);
    expect(view().beats.at(-1)!.status).toBe('blocked');
    expect(view().approvals).toHaveLength(0);
  });

  it('asks first before something hard to undo, even if Claude Code would not', async () => {
    const { engine, hook, view } = setup();
    const reply = hook('PreToolUse', 'Bash', { command: 'rm -rf build' });
    expect(reply).not.toHaveBeenCalled();
    expect(view().approvals[0]!.risk.tier).toBe(3);
    await engine.command({
      type: 'approve',
      sessionId: view().id,
      approvalId: view().approvals[0]!.approvalId,
    });
    expect(reply.mock.calls[0]![0].hookSpecificOutput.permissionDecision).toBe('allow');

    const relaxed = setup({ askBeforeRisky: false });
    expect(relaxed.hook('PreToolUse', 'Bash', { command: 'rm -rf build' })).toHaveBeenCalledWith();
  });

  it('holds the agent still while paused and lets it go on resume', async () => {
    const { engine, hook, view } = setup();
    await engine.command({ type: 'pause', sessionId: view().id });
    expect(view().paused).toBe(true);
    const reply = hook('PreToolUse', 'Edit', {
      file_path: '/app/a.ts',
      old_string: 'a',
      new_string: 'b',
    });
    expect(reply).not.toHaveBeenCalled();
    await engine.command({ type: 'resume', sessionId: view().id });
    expect(reply).toHaveBeenCalledWith();
    expect(view().paused).toBe(false);
  });

  it('hands the question back to Claude Code when nobody answers here', () => {
    vi.useFakeTimers();
    const { hook, view } = setup({ holdMs: 1_000 });
    const reply = hook('PermissionRequest', 'Bash', { command: 'npm install' });
    vi.advanceTimersByTime(1_001);
    expect(reply).toHaveBeenCalledWith();
    expect(view().approvals).toHaveLength(0);
    // The action is still waiting for an answer, only somewhere else.
    expect(view().beats.at(-1)!.status).toBe('waiting');
    vi.useRealTimers();
  });

  it('keeps one beat when the transcript and the hook describe the same call', () => {
    const { hook, view, write } = setup();
    const call = {
      type: 'tool_use',
      id: 'toolu_9',
      name: 'Bash',
      input: { command: 'npm install' },
    };
    write({ type: 'assistant', sessionId: 's1', message: { role: 'assistant', content: [call] } });
    const before = view().beats.length;
    hook('PermissionRequest', 'Bash', { command: 'npm install' }, 'toolu_9');
    expect(view().beats).toHaveLength(before);
    expect(view().beats.at(-1)!.status).toBe('waiting');
  });

  it('clears the question when the person answered in the terminal instead', () => {
    const { hook, view, write } = setup();
    hook('PermissionRequest', 'Bash', { command: 'npm install' }, 'toolu_7');
    expect(view().approvals).toHaveLength(1);
    const call = {
      type: 'tool_use',
      id: 'toolu_7',
      name: 'Bash',
      input: { command: 'npm install' },
    };
    write({ type: 'assistant', sessionId: 's1', message: { role: 'assistant', content: [call] } });
    expect(view().approvals).toHaveLength(0);
    expect(view().status).toBe('working');
  });

  it('leaves nothing hanging when AIView closes', async () => {
    const { engine, hook } = setup();
    const reply = hook('PermissionRequest', 'Bash', { command: 'npm install' });
    await engine.stop();
    expect(reply).toHaveBeenCalledWith();
  });
});
