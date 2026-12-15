import type { AgentEventInput, DistributiveOmit } from '@aiview/protocol';
import { Engine } from '../src';

export type Emit = DistributiveOmit<AgentEventInput, 'sessionId' | 'ts'>;

/** Feeds events into a fresh engine and returns the resulting view of session "s". */
export function run(events: Emit[], cwd = '/work/app') {
  const engine = new Engine();
  let ts = 1000;
  const all: Emit[] = [
    { type: 'session.started', source: { connector: 'test', agent: 'Test Agent' }, cwd },
    ...events,
  ];
  for (const event of all)
    engine.ingest('test', { ...event, sessionId: 's', ts: ts++ } as AgentEventInput);
  return { engine, view: engine.view('test:s')!, id: 'test:s' };
}

let call = 0;
export function tool(
  name: string,
  kind: Extract<Emit, { type: 'tool.started' }>['kind'],
  input: Record<string, unknown>,
  result: { ok?: boolean; output?: string } = {},
): Emit[] {
  const callId = `c${++call}`;
  return [
    { type: 'tool.started', callId, name, kind, input },
    { type: 'tool.finished', callId, ok: result.ok ?? true, output: result.output },
  ];
}
