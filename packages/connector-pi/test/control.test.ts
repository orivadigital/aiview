import { Engine, type HookCall } from '@aiview/engine';
import { describe, expect, it, vi } from 'vitest';
import { pi } from '../src';

const SESSION = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const FILE = `/home/me/.pi/agent/sessions/--home-me-shop--/2026-12-15T04-00-00-000Z_${SESSION}.jsonl`;

function setup() {
  let hooked: ((call: HookCall) => void) | undefined;
  const engine = new Engine();
  engine.use(
    pi(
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
  const call = (toolName: string, input: Record<string, unknown>) => {
    const reply = vi.fn();
    hooked!({
      body: {
        event: 'tool_call',
        sessionId: SESSION,
        sessionFile: FILE,
        cwd: '/home/me/shop',
        toolName,
        toolCallId: 'call_9',
        input,
      },
      reply,
    });
    return reply;
  };
  return { engine, call, id: `pi:${SESSION}` };
}

describe('control over Pi through AIView’s extension', () => {
  it('leaves everyday work alone and stops what is never allowed', () => {
    const { call } = setup();
    expect(call('bash', { command: 'npm test' })).toHaveBeenCalledWith();
    const never = call('bash', { command: 'rm -rf /' });
    expect(never).toHaveBeenCalledWith(
      expect.objectContaining({
        block: true,
        reason: expect.stringContaining('Stopped by AIView'),
      }),
    );
  });

  it('asks the person before what is hard to undo, and tells Pi their answer', async () => {
    const { engine, call, id } = setup();
    const reply = call('bash', { command: 'git push --force origin main' });
    const approval = engine.view(id)?.approvals[0];
    expect(approval).toBeDefined();
    expect(reply).not.toHaveBeenCalled();
    await engine.command({ type: 'deny', sessionId: id, approvalId: approval!.approvalId });
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ block: true }));

    const second = call('bash', { command: 'git push --force origin main' });
    const again = engine.view(id)?.approvals.at(-1);
    await engine.command({ type: 'approve', sessionId: id, approvalId: again!.approvalId });
    expect(second).toHaveBeenCalledWith({ block: false });
  });

  it('holds Pi still while paused', async () => {
    const { engine, call, id } = setup();
    // The session is known once something happened in it.
    call('bash', { command: 'rm -rf /' });
    await engine.command({ type: 'pause', sessionId: id });
    const reply = call('read', { path: 'README.md' });
    expect(reply).not.toHaveBeenCalled();
    await engine.command({ type: 'resume', sessionId: id });
    expect(reply).toHaveBeenCalledWith();
  });

  it('has no opinion on what it does not understand', () => {
    let hooked: ((call: HookCall) => void) | undefined;
    const engine = new Engine();
    engine.use(
      pi(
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
    const reply = vi.fn();
    hooked!({ body: { event: 'something_else' }, reply });
    expect(reply).toHaveBeenCalledWith();
  });
});
