import { open, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { LineBatch, LineFeed } from './connector';

export interface WatchOptions {
  /** Folder holding Claude Code's projects. Defaults to `~/.claude/projects`. */
  root?: string;
  pollMs?: number;
  /** Sessions touched within this window are replayed from the start; older ones wait until they grow. */
  recentMs?: number;
}

export const defaultRoot = () =>
  join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects');

interface Tracked {
  offset: number;
  partial: string;
}

/**
 * Follows every transcript under the projects folder by polling sizes.
 * Polling is deliberate: it behaves the same on every OS and network drive,
 * and a stat per active file once a second costs nothing.
 */
export function watchTranscripts(options: WatchOptions = {}): LineFeed {
  const root = options.root ?? defaultRoot();
  const pollMs = options.pollMs ?? 700;
  const recentMs = options.recentMs ?? 30 * 60_000;

  return {
    subscribe(listener) {
      const tracked = new Map<string, Tracked>();
      let first = true;
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const scan = async () => {
        for (const file of await listTranscripts(root)) {
          const info = await stat(file).catch(() => undefined);
          if (!info) continue;
          let state = tracked.get(file);
          if (!state) {
            const fresh = !first || Date.now() - info.mtimeMs <= recentMs;
            state = { offset: fresh ? 0 : info.size, partial: '' };
            tracked.set(file, state);
          }
          if (info.size < state.offset) state.offset = 0; // rewritten
          if (info.size === state.offset) continue;
          const batch = await readNew(file, state, info.size);
          if (batch.lines.length > 0 && !stopped) listener(batch);
        }
        first = false;
      };

      const loop = async () => {
        await scan().catch(() => {});
        if (!stopped) timer = setTimeout(loop, pollMs);
      };
      void loop();

      return () => {
        stopped = true;
        if (timer) clearTimeout(timer);
      };
    },
  };
}

async function readNew(file: string, state: Tracked, size: number): Promise<LineBatch> {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(size - state.offset);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, state.offset);
    state.offset += bytesRead;
    const text = state.partial + buffer.subarray(0, bytesRead).toString('utf8');
    const lines = text.split('\n');
    state.partial = lines.pop() ?? '';
    return { file, lines: lines.filter((line) => line.trim() !== '') };
  } finally {
    await handle.close();
  }
}

/** `<root>/<project>/<session>.jsonl` and `<root>/<project>/<session>/subagents/agent-*.jsonl`. */
async function listTranscripts(root: string): Promise<string[]> {
  const files: string[] = [];
  for (const project of await dirs(root)) {
    const projectDir = join(root, project);
    for (const entry of await readdir(projectDir, { withFileTypes: true }).catch(() => [])) {
      if (entry.isFile() && entry.name.endsWith('.jsonl')) files.push(join(projectDir, entry.name));
      else if (entry.isDirectory()) {
        const subagents = join(projectDir, entry.name, 'subagents');
        for (const name of await readdir(subagents).catch(() => [])) {
          if (name.endsWith('.jsonl')) files.push(join(subagents, name));
        }
      }
    }
  }
  return files;
}

async function dirs(path: string): Promise<string[]> {
  const entries = await readdir(path, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}
