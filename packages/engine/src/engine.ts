import {
  type AgentEvent,
  AgentEventInput,
  type Beat,
  type Command,
  type CommandResult,
  type Narration,
  NO_CAPABILITIES,
  type SessionSummary,
  type SessionView,
} from '@aiview/protocol';
import type { Connector } from './connector';
import { type NarrationAsk, NarrationCache, type Narrator, narrationRequest } from './narrator';
import type { Locale } from './phrases';
import { SessionBuilder } from './session';

/** A session view without the full beat list, plus only the beats that changed. */
export interface SessionDelta {
  view: Omit<SessionView, 'beats'>;
  beats: Beat[];
  /** Total number of beats, so a client can tell if it missed something. */
  beatCount: number;
}

export interface EngineUpdate {
  sessions: SessionSummary[];
  /** Ids of the sessions that changed since the previous update. */
  changed: string[];
}

export interface EngineOptions {
  /** How often listeners hear about changes, in ms. 33 ms ≈ 30 times a second. */
  flushMs?: number;
  log?: (level: 'debug' | 'info' | 'warn' | 'error', message: string, detail?: unknown) => void;
  /** Events kept per session. Older ones are dropped from the log (the view keeps its beats). */
  maxEventsPerSession?: number;
  /** Keeps session logs between runs. Without one, sessions live as long as the app is open. */
  store?: SessionStore;
  /**
   * Says that an event shows its whole session is not the person's agent at
   * work (AIView's own questions to an agent app, for one). The session is
   * dropped and nothing more from it is taken in.
   */
  ignore?: (event: AgentEventInput) => boolean;
}

interface Session {
  builder: SessionBuilder;
  events: AgentEvent[];
  connectorId: string;
  /** The connector's own session id. */
  localId: string;
  firstSeq: number;
  /** Brought back from an earlier run. */
  restored?: boolean;
}

type Listener = (update: EngineUpdate) => void;

/**
 * Where session logs are kept between runs. The engine tells it what to
 * write; how and where is the shell's business (the desktop app uses one file
 * per session in its data folder).
 */
export interface SessionStore {
  /** Events to add to the end of a session's log, in order. */
  append(sessionId: string, events: AgentEvent[]): void;
  /** The session starts over: what was kept is replaced by what comes next. */
  reset(sessionId: string): void;
}

/**
 * The engine is the one place events pass through: it validates them, orders
 * them into per-session logs, keeps the views current, and tells listeners at
 * a steady, bounded rate no matter how fast agents talk.
 */
export class Engine {
  private readonly connectors = new Map<string, Connector>();
  private readonly sessions = new Map<string, Session>();
  private readonly listeners = new Set<Listener>();
  private readonly dirty = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private narration: NarrationCache | undefined;
  private readonly store: SessionStore | undefined;
  /** Events not yet handed to the store, per session. */
  private readonly unsaved = new Map<string, AgentEvent[]>();
  private readonly flushMs: number;
  private readonly maxEvents: number;
  private readonly log: NonNullable<EngineOptions['log']>;
  private readonly ignore: EngineOptions['ignore'];
  private readonly ignored = new Set<string>();

  constructor(options: EngineOptions = {}) {
    this.flushMs = options.flushMs ?? 33;
    this.maxEvents = options.maxEventsPerSession ?? 50_000;
    this.log = options.log ?? (() => {});
    this.store = options.store;
    this.ignore = options.ignore;
  }

  /**
   * Brings back a session kept from an earlier run. A session that was in the
   * middle of something then is not in the middle of it now: it is shown at
   * rest, with nothing running and nothing waiting for an answer.
   */
  restore(connectorId: string, events: AgentEvent[]): void {
    const first = events[0];
    if (!first || this.sessions.has(first.sessionId)) return;
    const id = first.sessionId;
    if (!id.startsWith(`${connectorId}:`)) return;
    const capabilities = () => this.connectors.get(connectorId)?.capabilities ?? NO_CAPABILITIES;
    const builder = SessionBuilder.replay(id, events, capabilities);
    const session: Session = {
      builder,
      events: events.slice(-this.maxEvents),
      connectorId,
      localId: id.slice(connectorId.length + 1),
      firstSeq: Math.max(1, builder.lastSeq - this.maxEvents + 1),
      restored: true,
    };
    this.sessions.set(id, session);
    const view = builder.snapshot();
    const settle = (event: Record<string, unknown>) =>
      this.ingest(connectorId, {
        ...event,
        sessionId: session.localId,
        ts: view.updatedAt,
      } as AgentEventInput);
    for (const approval of view.approvals)
      settle({
        type: 'approval.resolved',
        approvalId: approval.approvalId,
        decision: 'expired',
        by: 'host',
      });
    if (view.paused) settle({ type: 'session.paused', paused: false });
    if (view.status === 'working' || view.status === 'needs_you')
      settle({ type: 'turn.ended', stop: 'unknown' });
  }

  use(connector: Connector): this {
    if (this.connectors.has(connector.id))
      throw new Error(`Connector "${connector.id}" is already registered`);
    this.connectors.set(connector.id, connector);
    return this;
  }

  /** Sets, or with nothing removes, who explains scenes in plain words. */
  narrateWith(narrator: Narrator | undefined): this {
    this.narration = narrator ? new NarrationCache(narrator) : undefined;
    return this;
  }

  /** Whether explanations are available at all, so an interface can skip asking. */
  get narrates(): boolean {
    return this.narration !== undefined;
  }

  /**
   * An explanation of one beat for a person, in their language. Asked for
   * when the beat is looked at, never ahead of time, and remembered after.
   */
  async narrate(
    sessionId: string,
    beatId: string,
    locale: Locale,
    ask: NarrationAsk = {},
  ): Promise<Narration | undefined> {
    if (!this.narration) return undefined;
    const beat = this.sessions
      .get(sessionId)
      ?.builder.snapshot()
      .beats.find((candidate) => candidate.id === beatId);
    const request = beat && narrationRequest(beat, locale, ask.depth);
    return request ? this.narration.get(request, ask.asked ?? false) : undefined;
  }

  async start(): Promise<void> {
    for (const connector of this.connectors.values()) {
      try {
        await connector.start({
          emit: (event) => this.ingest(connector.id, event),
          log: (level, message, detail) => this.log(level, `[${connector.id}] ${message}`, detail),
        });
      } catch (error) {
        // One broken connector must not take the others down.
        this.log('error', `[${connector.id}] failed to start`, error);
      }
    }
  }

  async stop(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.save();
    for (const connector of this.connectors.values()) {
      try {
        await connector.stop();
      } catch (error) {
        this.log('warn', `[${connector.id}] failed to stop cleanly`, error);
      }
    }
  }

  /** Accepts an event from a connector. Invalid events are dropped, never thrown. */
  ingest(connectorId: string, input: AgentEventInput): AgentEvent | undefined {
    const parsed = AgentEventInput.safeParse(input);
    if (!parsed.success) {
      this.log('warn', `[${connectorId}] dropped an invalid event`, parsed.error.issues);
      return undefined;
    }
    const id = `${connectorId}:${parsed.data.sessionId}`;
    if (this.ignored.has(id)) return undefined;
    if (this.ignore?.(parsed.data)) {
      this.ignored.add(id);
      if (this.sessions.delete(id)) {
        this.unsaved.delete(id);
        this.store?.reset(id);
        this.dirty.add(id);
        this.schedule();
      }
      return undefined;
    }
    let session = this.sessions.get(id);
    // The agent's own records are being read again from the top: they replace what was remembered.
    if (session && parsed.data.type === 'session.started' && parsed.data.fresh) {
      this.sessions.delete(id);
      this.unsaved.delete(id);
      this.store?.reset(id);
      session = undefined;
    }
    if (!session) {
      const capabilities = () => this.connectors.get(connectorId)?.capabilities ?? NO_CAPABILITIES;
      session = {
        builder: new SessionBuilder(id, capabilities),
        events: [],
        connectorId,
        localId: parsed.data.sessionId,
        firstSeq: 1,
      };
      this.sessions.set(id, session);
    }
    const event = { ...parsed.data, sessionId: id, seq: session.builder.lastSeq + 1 } as AgentEvent;
    session.events.push(event);
    if (session.events.length > this.maxEvents) {
      const drop = session.events.length - this.maxEvents;
      session.events.splice(0, drop);
      session.firstSeq += drop;
    }
    session.builder.apply(event);
    if (this.store) {
      const unsaved = this.unsaved.get(id);
      if (unsaved) unsaved.push(event);
      else this.unsaved.set(id, [event]);
    }
    this.dirty.add(id);
    this.schedule();
    return event;
  }

  list(): SessionSummary[] {
    return [...this.sessions.values()]
      .map((session) => session.builder.summary())
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** The session as it is now, or as it was right after event `atSeq`. */
  view(sessionId: string, atSeq?: number): SessionView | undefined {
    const session = this.sessions.get(sessionId);
    if (!session) return undefined;
    if (atSeq === undefined || atSeq >= session.builder.lastSeq) return session.builder.snapshot();
    const past = session.events.filter((event) => event.seq <= atSeq);
    const capabilities = () =>
      this.connectors.get(session.connectorId)?.capabilities ?? NO_CAPABILITIES;
    return SessionBuilder.replay(sessionId, past, capabilities).snapshot();
  }

  /** Only what changed after `sinceSeq`. Cheap enough to send 30 times a second. */
  delta(sessionId: string, sinceSeq: number): SessionDelta | undefined {
    const session = this.sessions.get(sessionId);
    if (!session) return undefined;
    const { beats, ...view } = session.builder.snapshot();
    return { view, beats: session.builder.beatsSince(sinceSeq), beatCount: beats.length };
  }

  /** Raw events, for the Engineer lens and for export. */
  events(sessionId: string, fromSeq = 1, toSeq = Number.POSITIVE_INFINITY): AgentEvent[] {
    const session = this.sessions.get(sessionId);
    if (!session) return [];
    return session.events.filter((event) => event.seq >= fromSeq && event.seq <= toSeq);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async command(command: Command): Promise<CommandResult> {
    const session = this.sessions.get(command.sessionId);
    if (!session) return { ok: false, error: 'unknown_session' };
    const connector = this.connectors.get(session.connectorId);
    const allowed = connector ? isAllowed(command, connector) : false;
    if (!connector?.command || !allowed) return { ok: false, error: 'unsupported' };
    try {
      return await connector.command({ ...command, sessionId: session.localId });
    } catch (error) {
      this.log('error', `[${connector.id}] command "${command.type}" failed`, error);
      return { ok: false, error: 'failed' };
    }
  }

  /** Deliver pending changes now. Tests use this; apps rely on the timer. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.save();
    if (this.dirty.size === 0) return;
    const update: EngineUpdate = { sessions: this.list(), changed: [...this.dirty] };
    this.dirty.clear();
    for (const listener of this.listeners) {
      try {
        listener(update);
      } catch (error) {
        this.log('error', 'a listener threw', error);
      }
    }
  }

  /** Hands what happened since the last save to the store. */
  private save(): void {
    if (!this.store) return;
    for (const [id, events] of this.unsaved) {
      try {
        this.store.append(id, events);
      } catch (error) {
        this.log('warn', 'could not save a session', error);
      }
    }
    this.unsaved.clear();
  }

  private schedule(): void {
    // With a store, changes are saved on the same beat even when nobody is watching.
    if (this.timer || (this.listeners.size === 0 && !this.store)) return;
    this.timer = setTimeout(() => this.flush(), this.flushMs);
  }
}

function isAllowed(command: Command, connector: Connector): boolean {
  const can = connector.capabilities;
  switch (command.type) {
    case 'pause':
    case 'resume':
      return can.pause;
    case 'approve':
      return can.approve && (command.input === undefined || can.editInput);
    case 'deny':
      return can.approve;
    case 'steer':
      return can.steer;
  }
}
