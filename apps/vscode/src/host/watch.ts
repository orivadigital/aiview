import { open, readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** What the panel is sent. The same shapes the desktop app's watcher sends. */
export type Found =
  | { type: 'lines'; connector: string; file: string; lines: string[]; start: boolean }
  | { type: 'files'; connector: string; file: string; text: string };

const names = (dir: string) => readdir(dir).catch(() => [] as string[]);
const under = async (dir: string) => (await names(dir)).map((name) => join(dir, name));
const flat = async (dirs: string[], inside: (dir: string) => Promise<string[]>) =>
  (await Promise.all(dirs.map(inside))).flat();

/** Where each agent keeps its records. Mirrors `tail.rs` in the desktop app. */
export const SOURCES: Record<
  string,
  { mode: 'lines' | 'files'; list(home: string): Promise<string[]> }
> = {
  'claude-code': {
    mode: 'lines',
    async list(home) {
      const root = join(process.env.CLAUDE_CONFIG_DIR ?? join(home, '.claude'), 'projects');
      const entries = await flat(await under(root), under);
      const subagents = await flat(
        entries.filter((entry) => !entry.endsWith('.jsonl')),
        (session) => under(join(session, 'subagents')),
      );
      return [...entries, ...subagents].filter((file) => file.endsWith('.jsonl'));
    },
  },
  codex: {
    mode: 'lines',
    async list(home) {
      const root = join(process.env.CODEX_HOME || join(home, '.codex'), 'sessions');
      const days = (await flat(await flat(await under(root), under), under)).sort();
      // A session is not resumed into a folder from last month.
      return (await flat(days.slice(-4), under)).filter((file) =>
        /[\\/]rollout-[^\\/]+\.jsonl$/.test(file),
      );
    },
  },
  grok: {
    mode: 'lines',
    async list(home) {
      const root = join(process.env.GROK_HOME || join(home, '.grok'), 'sessions');
      const sessions = await flat(await under(root), under);
      return sessions.map((session) => join(session, 'updates.jsonl'));
    },
  },
  pi: {
    mode: 'lines',
    async list(home) {
      const root = join(process.env.PI_CODING_AGENT_DIR || join(home, '.pi', 'agent'), 'sessions');
      return (await flat(await under(root), under)).filter((file) => file.endsWith('.jsonl'));
    },
  },
  gemini: {
    mode: 'files',
    async list(home) {
      const projects = await under(join(home, '.gemini', 'tmp'));
      return (await flat(projects, (project) => under(join(project, 'chats')))).filter((file) =>
        /[\\/]session-[^\\/]+\.json$/.test(file),
      );
    },
  },
};

export interface WatchOptions {
  home?: string;
  pollMs?: number;
  /** Sessions touched within this window are shown from their beginning. */
  recentMs?: number;
}

const MAX_WHOLE = 12 * 1024 * 1024;

/**
 * Follows the records of one kind of agent by polling sizes: the same on every
 * system and network drive, and one `stat` per file costs nothing.
 * Returns a function that stops it.
 */
export function watch(
  connector: string,
  send: (found: Found) => void,
  options: WatchOptions = {},
): () => void {
  const source = SOURCES[connector];
  if (!source) return () => {};
  const home = options.home ?? homedir();
  const recentMs = options.recentMs ?? 30 * 60_000;
  const seen = new Map<string, { offset: number; partial: string; stamp: string }>();
  let first = true;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const scan = async () => {
    for (const file of await source.list(home)) {
      const info = await stat(file).catch(() => undefined);
      if (!info?.isFile()) continue;
      let state = seen.get(file);
      if (!state) {
        const fresh = !first || Date.now() - info.mtimeMs <= recentMs;
        state = { offset: fresh ? 0 : info.size, partial: '', stamp: fresh ? '' : stampOf(info) };
        seen.set(file, state);
      }
      if (source.mode === 'files') {
        const stamp = stampOf(info);
        if (stamp === state.stamp) continue;
        state.stamp = stamp;
        if (info.size > MAX_WHOLE) continue;
        const text = await readFile(file, 'utf8').catch(() => undefined);
        if (text !== undefined && !stopped) send({ type: 'files', connector, file, text });
        continue;
      }
      if (info.size < state.offset) {
        // Rewritten from the top.
        state.offset = 0;
        state.partial = '';
      }
      if (info.size === state.offset) continue;
      const start = state.offset === 0 && state.partial === '';
      const handle = await open(file, 'r');
      try {
        const buffer = Buffer.alloc(info.size - state.offset);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, state.offset);
        state.offset += bytesRead;
        const lines = (state.partial + buffer.subarray(0, bytesRead).toString('utf8')).split('\n');
        state.partial = lines.pop() ?? '';
        const whole = lines.map((line) => line.trim()).filter(Boolean);
        if (whole.length > 0 && !stopped)
          send({ type: 'lines', connector, file, lines: whole, start });
      } finally {
        await handle.close();
      }
    }
    first = false;
  };

  const loop = async () => {
    await scan().catch(() => {});
    if (!stopped) timer = setTimeout(loop, options.pollMs ?? 700);
  };
  void loop();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

const stampOf = (info: { size: number; mtimeMs: number }) => `${info.size}:${info.mtimeMs}`;
