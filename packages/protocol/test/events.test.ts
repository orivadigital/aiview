import { describe, expect, it } from 'vitest';
import { AgentEventInput, Command } from '../src';

describe('event contract', () => {
  it('fills in defaults so connectors can stay terse', () => {
    const event = AgentEventInput.parse({
      type: 'tool.started',
      sessionId: 's',
      ts: 1,
      callId: 'c',
      name: 'Bash',
      kind: 'execute',
    });
    expect(event).toMatchObject({ input: {} });
    const usage = AgentEventInput.parse({ type: 'usage', sessionId: 's', ts: 1 });
    expect(usage).toMatchObject({ inputTokens: 0, outputTokens: 0, cachedTokens: 0 });
  });

  it('rejects events it cannot trust', () => {
    expect(AgentEventInput.safeParse({ type: 'tool.started', sessionId: 's', ts: 1 }).success).toBe(
      false,
    );
    expect(AgentEventInput.safeParse({ type: 'made.up', sessionId: 's', ts: 1 }).success).toBe(
      false,
    );
    expect(
      AgentEventInput.safeParse({
        type: 'tool.started',
        sessionId: 's',
        ts: 1,
        callId: 'c',
        name: 'x',
        kind: 'teleport',
      }).success,
    ).toBe(false);
  });

  it('validates commands', () => {
    expect(Command.safeParse({ type: 'approve', sessionId: 's', approvalId: 'a' }).success).toBe(
      true,
    );
    expect(Command.safeParse({ type: 'approve', sessionId: 's' }).success).toBe(false);
  });
});
