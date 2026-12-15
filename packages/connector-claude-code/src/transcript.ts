import type { AgentEventInput, DistributiveOmit } from '@aiview/protocol';
import { toolKind } from './tools';

type Emit = DistributiveOmit<AgentEventInput, 'sessionId' | 'ts' | 'agentId'>;

const MAX_OUTPUT = 2000;
/** User lines that Claude Code writes on its own behalf, not things the person typed. */
const NOT_A_PROMPT =
  /^\s*<(command-name|command-message|local-command-stdout|local-command-stderr|system-reminder|bash-input|bash-stdout|task-notification)\b/;
const INTERRUPTED = /^\[Request interrupted by user/;

interface Block {
  type?: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}

interface Line {
  type?: string;
  subtype?: string;
  timestamp?: string;
  cwd?: string;
  isSidechain?: boolean;
  isMeta?: boolean;
  agentId?: string;
  message?: {
    id?: string;
    model?: string;
    content?: string | Block[];
    stop_reason?: string | null;
    usage?: {
      input_tokens?: number;
      output_tokens?: number;
      cache_read_input_tokens?: number;
      cache_creation_input_tokens?: number;
    };
  };
}

/**
 * Reads one Claude Code transcript (the JSONL file under `~/.claude/projects`)
 * line by line and says what happened in AIView's terms.
 *
 * Pure and synchronous: no files, no clock. Anything it does not recognise is
 * skipped, because the transcript format changes between Claude Code versions
 * and an unknown line must never break the lines around it.
 */
export class ClaudeCodeTranscript {
  private started = false;
  private lastTs = 0;
  private readonly countedUsage = new Set<string>();

  constructor(
    private readonly sessionId: string,
    /** Set when this file is a subagent's own transcript. */
    private readonly agentId?: string,
    /** The file is being read from its first line, so the session starts over. */
    private readonly fresh = false,
  ) {}

  feed(text: string): AgentEventInput[] {
    const trimmed = text.trim();
    if (!trimmed) return [];
    let line: Line;
    try {
      line = JSON.parse(trimmed) as Line;
    } catch {
      return [];
    }
    if (!line || typeof line !== 'object') return [];

    const parsed = line.timestamp ? Date.parse(line.timestamp) : Number.NaN;
    const ts = Number.isNaN(parsed) ? this.lastTs : parsed;
    this.lastTs = ts;
    const agentId = this.agentId ?? (line.isSidechain ? (line.agentId ?? 'subagent') : undefined);

    const out: Emit[] = [];
    if (!this.started && !this.agentId && (line.type === 'user' || line.type === 'assistant')) {
      this.started = true;
      out.push({
        type: 'session.started',
        source: { connector: 'claude-code', agent: 'Claude Code' },
        cwd: line.cwd,
        model: line.message?.model,
        ...(this.fresh ? { fresh: true } : {}),
      });
    }

    if (line.type === 'user') this.user(line, out, agentId !== undefined);
    else if (line.type === 'assistant') this.assistant(line, out, agentId !== undefined);
    else if (line.type === 'system' && line.subtype === 'compact_boundary') {
      out.push({ type: 'notice', level: 'info', code: 'compacted' });
    }

    return out.map(
      (event) => ({ ...event, sessionId: this.sessionId, ts, agentId }) as AgentEventInput,
    );
  }

  private user(line: Line, out: Emit[], isSubagent: boolean): void {
    const content = line.message?.content;
    if (typeof content === 'string') {
      this.prompt(content, line, out, isSubagent);
      return;
    }
    if (!Array.isArray(content)) return;
    const texts: string[] = [];
    for (const block of content) {
      if (block.type === 'tool_result' && block.tool_use_id) {
        out.push({
          type: 'tool.finished',
          callId: block.tool_use_id,
          ok: block.is_error !== true,
          output: clip(resultText(block.content)),
        });
      } else if (block.type === 'text' && block.text) {
        texts.push(block.text);
      }
    }
    if (texts.length > 0) this.prompt(texts.join('\n'), line, out, isSubagent);
  }

  private prompt(text: string, line: Line, out: Emit[], isSubagent: boolean): void {
    if (INTERRUPTED.test(text)) {
      out.push({ type: 'turn.ended', stop: 'interrupted' });
      return;
    }
    // A subagent's "user" is the main agent handing it a task, not the person.
    if (isSubagent || line.isMeta || NOT_A_PROMPT.test(text)) return;
    out.push({ type: 'turn.started', prompt: text.trim() });
  }

  private assistant(line: Line, out: Emit[], isSubagent: boolean): void {
    const message = line.message;
    if (!message || !Array.isArray(message.content)) return;
    for (const block of message.content) {
      if (block.type === 'thinking' && block.thinking) {
        out.push({ type: 'reasoning', text: block.thinking });
      } else if (block.type === 'text' && block.text?.trim()) {
        out.push({ type: 'message', text: block.text });
      } else if (block.type === 'tool_use' && block.id && block.name) {
        out.push({
          type: 'tool.started',
          callId: block.id,
          name: block.name,
          kind: toolKind(block.name),
          input: isRecord(block.input) ? block.input : {},
        });
      }
    }
    // Claude Code writes one line per content block and repeats the usage on each.
    const usage = message.usage;
    if (usage && message.id && !this.countedUsage.has(message.id)) {
      this.countedUsage.add(message.id);
      out.push({
        type: 'usage',
        inputTokens: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
        outputTokens: usage.output_tokens ?? 0,
        cachedTokens: usage.cache_read_input_tokens ?? 0,
      });
    }
    if (message.stop_reason === 'end_turn' && !isSubagent) {
      out.push({ type: 'turn.ended', stop: 'completed' });
    }
  }
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : ''))
    .filter(Boolean)
    .join('\n');
}

function clip(text: string): string | undefined {
  if (!text) return undefined;
  return text.length <= MAX_OUTPUT ? text : `${text.slice(0, MAX_OUTPUT)}\n…`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
