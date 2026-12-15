import {
  type AgentEvent,
  type Beat,
  type Capabilities,
  type Depth,
  type EventOf,
  NO_CAPABILITIES,
  type Phrase,
  type SessionSummary,
  type SessionView,
  type WorkType,
} from '@aiview/protocol';
import { basename, clip, describeTool, mergedPhrase } from './describe';
import { assessRisk } from './risk';
import { settleScene, startScene, updateScene } from './scene';
import { buildStages } from './stages';

/** Identical action→result pairs in a row before a session is called stuck. */
export const STUCK_AFTER = 4;
/** Facts kept on a merged beat. The count keeps growing; the list stays readable. */
const MAX_MERGED_FACTS = 12;
const MAX_OUTPUT = 4000;
/** Output kept per running tool so its scene can be rebuilt as more arrives. */
const MAX_LIVE_OUTPUT = 64_000;

const IDLE: Phrase = { key: 'now.idle' };

interface OpenCall {
  beatId: string;
  signature: string;
  /** Output streamed so far. */
  output: string;
}

/**
 * Folds one session's event log into the view a person sees.
 *
 * The view is a pure function of the log: applying the same events in the same
 * order always yields the same view. That is what makes checkpoints, scrubbing
 * and replay trivial, and it is why nothing here reads a clock or does I/O.
 *
 * Beats are replaced, never mutated, so a UI can compare them by reference.
 */
export class SessionBuilder {
  private view: SessionView;
  private readonly beatIndex = new Map<string, number>();
  private readonly open = new Map<string, OpenCall>();
  /** Beat id → number of its tool calls still running. */
  private readonly running = new Map<string, number>();
  private readonly approvalBeat = new Map<string, string>();
  private lastSignature = '';
  private repeats = 0;
  private turnActions = 0;
  private turnKinds = new Set<WorkType>();
  private turnVerified = false;

  /** Read when a view is handed out: what a connector can do may change while it runs. */
  private readonly can: () => Capabilities;

  constructor(id: string, capabilities: Capabilities | (() => Capabilities) = NO_CAPABILITIES) {
    this.can = typeof capabilities === 'function' ? capabilities : () => capabilities;
    this.view = {
      id,
      source: { connector: 'unknown', agent: 'Agent' },
      title: '',
      status: 'idle',
      paused: false,
      now: { kind: 'waiting', phrase: IDLE },
      depth: 'shallow',
      beats: [],
      approvals: [],
      subagents: [],
      checkpoints: [],
      stages: [],
      usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: 0 },
      startedAt: 0,
      updatedAt: 0,
      lastSeq: 0,
      capabilities: this.can(),
    };
  }

  private stagedAt = -1;

  static replay(
    id: string,
    events: Iterable<AgentEvent>,
    capabilities?: Capabilities | (() => Capabilities),
  ): SessionBuilder {
    const builder = new SessionBuilder(id, capabilities);
    for (const event of events) builder.apply(event);
    return builder;
  }

  /** A view safe to hand to a UI: later events never change it. */
  snapshot(): SessionView {
    const v = this.view;
    // Stages are worked out from the beats, and only again when something has happened since.
    if (this.stagedAt !== v.lastSeq) {
      v.stages = buildStages(v.beats, v.subagents, v.status === 'working');
      this.stagedAt = v.lastSeq;
    }
    return {
      ...v,
      capabilities: this.can(),
      beats: v.beats.slice(),
      approvals: v.approvals.slice(),
      subagents: v.subagents.slice(),
      checkpoints: v.checkpoints.slice(),
      usage: { ...v.usage },
    };
  }

  summary(): SessionSummary {
    const v = this.view;
    return {
      id: v.id,
      source: v.source,
      title: v.title,
      status: v.status,
      paused: v.paused,
      now: v.now,
      startedAt: v.startedAt,
      updatedAt: v.updatedAt,
      approvals: v.approvals.length,
    };
  }

  /** Beats that changed after `seq`, for sending only what is new. */
  beatsSince(seq: number): Beat[] {
    const beats = this.view.beats;
    let start = beats.length;
    while (start > 0 && beats[start - 1]!.lastSeq > seq) start--;
    // A long-running beat may sit before newer ones; include any stragglers.
    const changed = beats.slice(start);
    for (let i = start - 1; i >= 0 && i >= start - 64; i--) {
      if (beats[i]!.lastSeq > seq) changed.unshift(beats[i]!);
    }
    return changed;
  }

  get lastSeq(): number {
    return this.view.lastSeq;
  }

  apply(event: AgentEvent): void {
    const v = this.view;
    if (v.startedAt === 0) v.startedAt = event.ts;
    v.updatedAt = Math.max(v.updatedAt, event.ts);
    v.lastSeq = event.seq;

    switch (event.type) {
      case 'session.started':
        v.source = event.source;
        v.cwd = event.cwd ?? v.cwd;
        v.model = event.model ?? v.model;
        v.title = event.title ?? v.title ?? '';
        if (!v.title && v.cwd) v.title = basename(v.cwd);
        break;

      case 'session.ended':
        v.status = 'ended';
        v.stop = event.stop;
        v.now = { kind: 'waiting', phrase: { key: `now.ended.${event.stop}` } };
        this.settleRunning(event);
        break;

      case 'turn.started':
        this.onTurnStarted(event);
        break;

      case 'turn.ended':
        v.stop = event.stop;
        v.depth = this.depth();
        this.settleRunning(event);
        if (v.status !== 'ended') {
          v.status = v.approvals.length > 0 ? 'needs_you' : 'idle';
          v.now = { kind: 'waiting', phrase: { key: `now.stopped.${event.stop}` } };
        }
        break;

      case 'message':
        this.push(event, {
          kind: 'talking',
          status: 'ok',
          phrase: { key: 'say.message' },
          text: event.text,
        });
        this.working('talking', { key: 'now.talking' });
        break;

      case 'reasoning': {
        const last = v.beats.at(-1);
        if (last && last.kind === 'thinking' && last.agentId === event.agentId) {
          this.replace(last, {
            text: `${last.text ?? ''}\n\n${event.text}`,
            lastSeq: event.seq,
            endTs: event.ts,
          });
        } else {
          this.push(event, {
            kind: 'thinking',
            status: 'ok',
            phrase: { key: 'think' },
            text: event.text,
          });
        }
        this.working('thinking', { key: 'now.thinking' });
        break;
      }

      case 'tool.started':
        this.onToolStarted(event);
        break;

      case 'tool.progress':
        this.onToolProgress(event);
        break;

      case 'tool.finished':
        this.onToolFinished(event);
        break;

      case 'approval.requested':
        this.onApprovalRequested(event);
        break;

      case 'session.paused':
        v.paused = event.paused;
        break;

      case 'approval.resolved':
        this.onApprovalResolved(event);
        break;

      case 'subagent.started':
        v.subagents = [
          ...v.subagents.filter((s) => s.agentId !== event.agentId),
          { agentId: event.agentId, label: event.label, task: event.task, status: 'working' },
        ];
        break;

      case 'subagent.ended':
        v.subagents = v.subagents.map((s) =>
          s.agentId === event.agentId ? { ...s, status: event.ok ? 'done' : 'failed' } : s,
        );
        break;

      case 'usage':
        v.usage.inputTokens += event.inputTokens;
        v.usage.outputTokens += event.outputTokens;
        v.usage.cachedTokens += event.cachedTokens;
        v.usage.costUsd += event.costUsd ?? 0;
        break;

      case 'notice':
        this.push(event, {
          kind: 'waiting',
          status: event.level === 'error' ? 'failed' : 'ok',
          phrase: { key: `notice.${event.code}` },
          text: event.text,
        });
        break;
    }
  }

  private onTurnStarted(event: EventOf<'turn.started'>): void {
    const v = this.view;
    this.turnActions = 0;
    this.turnKinds = new Set();
    this.turnVerified = false;
    this.repeats = 0;
    this.lastSignature = '';
    v.stop = undefined;
    v.depth = 'shallow';
    const label = event.prompt ? clip(event.prompt, 80) : undefined;
    v.checkpoints = [
      ...v.checkpoints,
      { id: `c${event.seq}`, seq: event.seq, ts: event.ts, label },
    ];
    if (!v.title && label) v.title = label;
    this.push(event, {
      kind: 'asking',
      status: 'ok',
      phrase: { key: 'you.asked' },
      text: event.prompt,
      actor: 'you',
    });
    this.working('thinking', { key: 'now.starting' });
  }

  private onToolStarted(event: EventOf<'tool.started'>): void {
    const v = this.view;
    const described = describeTool(event.kind, event.name, event.input, v.cwd);
    const risk = assessRisk(event.kind, event.name, event.input, v.cwd);
    const signature = `${event.name}:${stableStringify(event.input)}`;
    this.turnActions++;
    this.turnKinds.add(described.work);
    if (described.phrase.key === 'run.tests' || described.phrase.key === 'run.checks') {
      this.turnVerified = true;
    }
    this.working(described.work, described.phrase);

    // An approval already made a beat for this call: bring it to life.
    const waitingId = this.approvalBeat.get(event.callId);
    const waiting = waitingId ? this.beat(waitingId) : undefined;
    if (waiting) {
      // The call went ahead, so whoever was asked has answered, here or in the agent's own prompt.
      if (waiting.status === 'waiting') {
        this.replace(waiting, { status: 'running', lastSeq: event.seq });
        this.dropApprovalsOf(waiting.id);
      }
      this.track(event.callId, waiting.id, signature);
      return;
    }

    // Reading five files in a row is one thought, not five.
    const last = v.beats.at(-1);
    const merged = last ? mergedPhrase(described.work, last.count + 1) : undefined;
    if (
      last &&
      merged &&
      last.kind === described.work &&
      last.callIds.length > 0 &&
      last.agentId === event.agentId &&
      last.risk.tier === 1 &&
      risk.tier === 1 &&
      last.status !== 'failed'
    ) {
      this.replace(last, {
        count: last.count + 1,
        phrase: merged,
        status: 'running',
        facts:
          last.facts.length < MAX_MERGED_FACTS ? [...last.facts, ...described.facts] : last.facts,
        callIds: [...last.callIds, event.callId],
        lastSeq: event.seq,
        raw: undefined,
        // Several actions share this beat; no single scene speaks for them all.
        scene: undefined,
      });
      this.track(event.callId, last.id, signature);
      return;
    }

    if (event.kind === 'web_fetch') this.markOpened(event);

    const beat = this.push(event, {
      kind: described.work,
      status: 'running',
      phrase: described.phrase,
      facts: described.facts,
      risk,
      callIds: [event.callId],
      scene: startScene(event.kind, event.input, v.cwd, described.phrase.key),
      raw: { name: event.name, toolKind: event.kind, input: event.input },
    });
    this.track(event.callId, beat.id, signature);
  }

  /** When the agent opens a page it found by searching, the search shows which one. */
  private markOpened(event: EventOf<'tool.started'>): void {
    const url = typeof event.input.url === 'string' ? event.input.url.replace(/\/$/, '') : '';
    if (!url) return;
    for (const beat of this.view.beats.slice(-16)) {
      const scene = beat.scene;
      if (scene?.type !== 'browser' || scene.mode !== 'search') continue;
      if (!scene.results.some((result) => !result.opened && result.url.replace(/\/$/, '') === url))
        continue;
      this.replace(beat, {
        lastSeq: event.seq,
        scene: {
          ...scene,
          results: scene.results.map((result) =>
            result.url.replace(/\/$/, '') === url ? { ...result, opened: true } : result,
          ),
        },
      });
    }
  }

  private onToolProgress(event: EventOf<'tool.progress'>): void {
    const call = this.open.get(event.callId);
    if (!call) return;
    call.output = (call.output + event.output).slice(-MAX_LIVE_OUTPUT);
    const beat = this.beat(call.beatId);
    if (!beat?.scene || beat.count > 1) return;
    this.replace(beat, { scene: updateScene(beat.scene, call.output), lastSeq: event.seq });
  }

  private onToolFinished(event: EventOf<'tool.finished'>): void {
    const call = this.open.get(event.callId);
    if (!call) return;
    this.open.delete(event.callId);
    const beat = this.beat(call.beatId);
    if (!beat) return;

    const left = (this.running.get(beat.id) ?? 1) - 1;
    this.running.set(beat.id, left);
    const failed = !event.ok && beat.count === 1;
    const output = event.output ?? call.output;
    this.replace(beat, {
      scene:
        beat.scene && beat.count === 1
          ? updateScene(beat.scene, output, { ok: event.ok })
          : beat.scene,
      status: failed ? 'failed' : left > 0 ? 'running' : beat.status === 'failed' ? 'failed' : 'ok',
      endTs: event.ts,
      lastSeq: event.seq,
      raw:
        beat.raw && event.output !== undefined
          ? { ...beat.raw, output: clip4k(event.output) }
          : beat.raw,
    });

    // The same action with the same result, again and again, is a loop.
    const signature = `${call.signature}=>${event.ok}:${event.output ?? ''}`;
    this.repeats = signature === this.lastSignature ? this.repeats + 1 : 1;
    this.lastSignature = signature;
    if (this.repeats === STUCK_AFTER && this.view.status === 'working') {
      this.view.status = 'stuck';
      this.push(event, {
        kind: 'waiting',
        status: 'failed',
        phrase: { key: 'notice.stuck', params: { count: STUCK_AFTER } },
      });
    }
  }

  private onApprovalRequested(event: EventOf<'approval.requested'>): void {
    const v = this.view;
    const described = describeTool(event.kind, event.name, event.input, v.cwd);
    const risk = assessRisk(event.kind, event.name, event.input, v.cwd);
    v.approvals = [
      ...v.approvals,
      {
        approvalId: event.approvalId,
        seq: event.seq,
        ts: event.ts,
        phrase: described.phrase,
        facts: described.facts,
        // Anything an agent stops to ask about is at least "check this".
        risk: risk.tier === 1 ? { tier: 2, reasons: ['asked_first'] } : risk,
        scene: startScene(event.kind, event.input, v.cwd, described.phrase.key),
        raw: { name: event.name, input: event.input },
        agentId: event.agentId,
      },
    ];
    // The call may already be on the stage (its transcript line arrived first): then it waits in place.
    const known = event.callId ? this.beatOfCall(event.callId) : undefined;
    const beat =
      known && known.callIds.length === 1
        ? this.replace(known, { status: 'waiting', lastSeq: event.seq })
        : this.push(event, {
            kind: described.work,
            status: 'waiting',
            phrase: described.phrase,
            facts: described.facts,
            risk,
            callIds: event.callId ? [event.callId] : [],
            scene: startScene(event.kind, event.input, v.cwd, described.phrase.key),
            raw: { name: event.name, toolKind: event.kind, input: event.input },
          });
    this.approvalBeat.set(event.approvalId, beat.id);
    if (event.callId) this.approvalBeat.set(event.callId, beat.id);
    v.status = 'needs_you';
    v.now = { kind: 'waiting', phrase: { key: 'now.needs_you' } };
  }

  private onApprovalResolved(event: EventOf<'approval.resolved'>): void {
    const v = this.view;
    v.approvals = v.approvals.filter((a) => a.approvalId !== event.approvalId);
    const beatId = this.approvalBeat.get(event.approvalId);
    const beat = beatId ? this.beat(beatId) : undefined;
    // Expired: the question went back to the agent's own prompt, so the beat keeps waiting.
    if (beat && beat.status === 'waiting' && event.decision !== 'expired') {
      this.replace(beat, {
        status: event.decision === 'denied' ? 'blocked' : 'running',
        lastSeq: event.seq,
        endTs: event.decision === 'denied' ? event.ts : undefined,
      });
    }
    if (v.status === 'needs_you' && v.approvals.length === 0) v.status = 'working';
  }

  private working(kind: WorkType, phrase: Phrase): void {
    const v = this.view;
    if (v.status === 'ended' || v.status === 'stuck') return;
    if (v.approvals.length > 0) return;
    v.status = 'working';
    v.now = { kind, phrase };
  }

  /** When a turn ends, nothing can still be running. */
  private settleRunning(event: AgentEvent): void {
    for (const beat of this.view.beats.slice(-32)) {
      if (beat.status === 'running')
        this.replace(beat, {
          status: 'ok',
          endTs: event.ts,
          lastSeq: event.seq,
          scene: beat.scene && settleScene(beat.scene),
        });
    }
    this.open.clear();
    this.running.clear();
  }

  private depth(): Depth {
    if (this.turnActions < 3) return 'shallow';
    if (this.turnVerified || this.turnActions >= 12 || this.turnKinds.has('delegating'))
      return 'deep';
    return 'structured';
  }

  private track(callId: string, beatId: string, signature: string): void {
    this.open.set(callId, { beatId, signature, output: '' });
    this.running.set(beatId, (this.running.get(beatId) ?? 0) + 1);
  }

  /** The beat a call that is still open belongs to. */
  private beatOfCall(callId: string): Beat | undefined {
    const open = this.open.get(callId);
    return open ? this.beat(open.beatId) : undefined;
  }

  /** Removes the questions about a beat that no longer needs an answer. */
  private dropApprovalsOf(beatId: string): void {
    const v = this.view;
    v.approvals = v.approvals.filter((a) => this.approvalBeat.get(a.approvalId) !== beatId);
    if (v.status === 'needs_you' && v.approvals.length === 0) v.status = 'working';
  }

  private beat(id: string): Beat | undefined {
    const index = this.beatIndex.get(id);
    return index === undefined ? undefined : this.view.beats[index];
  }

  private push(
    event: AgentEvent,
    partial: Partial<Beat> & Pick<Beat, 'kind' | 'status' | 'phrase'>,
  ): Beat {
    const beat: Beat = {
      id: `b${event.seq}`,
      seq: event.seq,
      lastSeq: event.seq,
      ts: event.ts,
      facts: [],
      risk: { tier: 1, reasons: [] },
      count: 1,
      callIds: [],
      agentId: event.agentId,
      ...partial,
    };
    this.beatIndex.set(beat.id, this.view.beats.length);
    this.view.beats.push(beat);
    return beat;
  }

  private replace(beat: Beat, changes: Partial<Beat>): Beat {
    const index = this.beatIndex.get(beat.id);
    const next = { ...beat, ...changes };
    if (index !== undefined) this.view.beats[index] = next;
    return next;
  }
}

function clip4k(text: string): string {
  return text.length <= MAX_OUTPUT ? text : `${text.slice(0, MAX_OUTPUT)}\n…`;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? '';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`;
}
