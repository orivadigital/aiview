import type { AgentEventInput, Source } from '@aiview/protocol';
import { AcpSession } from './session';

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Reads a stream of ACP messages, one JSON value at a time: the JSON-RPC
 * traffic between an editor and an agent, or the log an agent keeps of it.
 * A line may be the whole message, or only its `params`, or only the update.
 */
export class AcpLog {
  private readonly session: AcpSession;
  /** Permission questions waiting for their answer, by JSON-RPC id. */
  private readonly asked = new Map<string, { approvalId: string; options: unknown }>();
  /** Prompts waiting for the turn to end, by JSON-RPC id. */
  private readonly prompts = new Set<string>();

  constructor(sessionId: string, source: Source, options: { cwd?: string; fresh?: boolean } = {}) {
    this.session = new AcpSession(sessionId, source, options);
  }

  feed(raw: string): AgentEventInput[] {
    let line: unknown;
    try {
      line = JSON.parse(raw);
    } catch {
      return [];
    }
    return this.message(line);
  }

  message(line: unknown): AgentEventInput[] {
    if (!isRecord(line)) return [];
    const stamp = line.timestamp ?? line.ts ?? line.time;
    const ts =
      typeof stamp === 'number' ? stamp : typeof stamp === 'string' ? Date.parse(stamp) : undefined;
    // Some logs wrap the message: `{ timestamp, message: {…} }`.
    const inner = isRecord(line.message)
      ? line.message
      : isRecord(line.payload)
        ? line.payload
        : line;
    const id = inner.id === undefined || inner.id === null ? undefined : String(inner.id);
    const params = isRecord(inner.params) ? inner.params : undefined;

    if (inner.method === 'session/update' && params) return this.session.update(params.update, ts);
    if (inner.method === 'session/prompt' && params) {
      if (id) this.prompts.add(id);
      return this.session.prompted(params.prompt, ts);
    }
    if (inner.method === 'session/request_permission' && params) {
      const approvalId = id ?? `ask-${this.asked.size + 1}`;
      if (id) this.asked.set(id, { approvalId, options: params.options });
      return this.session.asks(approvalId, params.toolCall, ts);
    }
    if (id && isRecord(inner.result)) {
      const question = this.asked.get(id);
      if (question) {
        this.asked.delete(id);
        return this.session.answered(
          question.approvalId,
          inner.result.outcome,
          question.options,
          ts,
        );
      }
      if (this.prompts.delete(id) || typeof inner.result.stopReason === 'string')
        return this.session.stopped(String(inner.result.stopReason ?? 'end_turn'), ts);
      return [];
    }
    if (inner.method) return [];
    // No envelope at all: the line is the params or the update itself.
    const update = isRecord(inner.update) ? inner.update : inner;
    return this.session.update(update, ts);
  }
}
