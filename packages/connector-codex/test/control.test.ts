import { Engine, type HookCall } from '@aiview/engine';
import { describe, expect, it, vi } from 'vitest';
import { codex } from '../src';

const SESSION = '0a1b2c3d-1111-2222-3333-444455556666';
const ROLLOUT = `/home/me/.codex/sessions/2026/12/15/rollout-2026-12-15T10-00-00-${SESSION}.jsonl`;

function setup() {
  let hooked: ((call: HookCall) => void) | undefined;
  const engine = new Engine();
  engine.use(
    codex(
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
  const call = (body: Record<string, unknown>) => {
    const reply = vi.fn();
    hooked!({ body: { session_id: 'thread-1', transcript_path: ROLLOUT, ...body }, reply });
    return reply;
  };
  return { engine, call, id: `codex:${SESSION}` };
}

describe('control over Codex through its hooks', () => {
  it('answers a permission question from AIView, in the session its records belong to', async () => {
    const { engine, call, id } = setup();
    const reply = call({
      hook_event_name: 'PermissionRequest',
      tool_name: 'Bash',
      tool_input: { command: 'npm install left-pad', description: null },
    });
    const approval = engine.view(id)?.approvals[0];
    expect(approval).toBeDefined();
    expect(reply).not.toHaveBeenCalled();
    await engine.command({ type: 'approve', sessionId: id, approvalId: approval!.approvalId });
    expect(reply).toHaveBeenCalledWith({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } },
    });
  });

  it('stops what is never allowed and leaves everyday work alone', () => {
    const { call } = setup();
    const everyday = call({
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'npm test' },
    });
    expect(everyday).toHaveBeenCalledWith();
    const never = call({
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'rm -rf /' },
    });
    expect(never.mock.calls[0]?.[0]).toMatchObject({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny' },
    });
  });
});
