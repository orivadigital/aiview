import type { AgentEventInput, Capabilities, Command, CommandResult } from '@aiview/protocol';

export interface ConnectorContext {
  /** Hand an event to the engine. Session ids only need to be unique within the connector. */
  emit(event: AgentEventInput): void;
  log(level: 'debug' | 'info' | 'warn' | 'error', message: string, detail?: unknown): void;
}

/**
 * A connector watches one kind of agent and reports what it does.
 *
 * Connectors observe. They do not start agents, and they do not sit between
 * the person and their agent: if AIView is closed, nothing changes for the agent.
 */
export interface Connector {
  /** Stable id, used to namespace sessions. Lowercase, e.g. `claude-code`. */
  readonly id: string;
  readonly name: string;
  /** What this connector can do to a running agent. Be honest: the UI shows only this. */
  readonly capabilities: Capabilities;
  start(context: ConnectorContext): void | Promise<void>;
  stop(): void | Promise<void>;
  /** Called only for commands the capabilities allow. `sessionId` is the connector's own id. */
  command?(command: Command): Promise<CommandResult>;
}
