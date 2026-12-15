import type { Fact, Phrase, ToolKind, WorkType } from '@aiview/protocol';

export interface Description {
  work: WorkType;
  phrase: Phrase;
  facts: Fact[];
}

type Input = Record<string, unknown>;

const str = (input: Input, ...keys: string[]): string | undefined => {
  for (const key of keys) {
    const value = input[key];
    if (typeof value === 'string' && value.trim() !== '') return value;
  }
  return undefined;
};

export const fileOf = (input: Input) =>
  str(input, 'file_path', 'filePath', 'path', 'file', 'notebook_path', 'target_file');
export const commandOf = (input: Input) => {
  const command = input.command ?? input.cmd;
  if (Array.isArray(command)) return command.join(' ');
  return str(input, 'command', 'cmd', 'script');
};

export function basename(path: string): string {
  const clean = path.replace(/[\\/]+$/, '');
  const index = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  return index === -1 ? clean : clean.slice(index + 1);
}

/** Shortens a path for display: relative to the workspace when it is inside it. */
export function displayPath(path: string, cwd?: string): string {
  if (cwd && (path.startsWith(`${cwd}/`) || path.startsWith(`${cwd}\\`))) {
    return path.slice(cwd.length + 1);
  }
  return path;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/**
 * Commands people recognise, in the order they are checked. The first match
 * names the beat; anything else is "a command" with the text as a fact.
 */
const COMMANDS: ReadonlyArray<[RegExp, string]> = [
  [
    /\b(vitest|jest|pytest|playwright|mocha|rspec|phpunit)\b|\b(go|cargo|npm|pnpm|yarn|bun|deno|dotnet|mix)\s+(run\s+)?test\b/,
    'run.tests',
  ],
  [
    /\b(tsc|mypy|pyright|eslint|biome|ruff|clippy|prettier)\b|\b(npm|pnpm|yarn|bun)\s+(run\s+)?(lint|typecheck|check)\b/,
    'run.checks',
  ],
  [
    /\b(npm|pnpm|yarn|bun)\s+(install|add|i|ci)\b|\bpip3?\s+install\b|\bcargo\s+add\b|\bgo\s+get\b|\bbrew\s+install\b|\buv\s+(add|sync)\b/,
    'run.install',
  ],
  [
    /\b(npm|pnpm|yarn|bun)\s+(run\s+)?build\b|\b(cargo|go)\s+build\b|\bmake\b|\bvite\s+build\b|\bnext\s+build\b/,
    'run.build',
  ],
  [
    /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(dev|start|serve)\b|\b(vite|next\s+dev|uvicorn|flask\s+run|rails\s+s)\b/,
    'run.server',
  ],
  [/\bgit\s+push\b/, 'run.git.push'],
  [/\bgit\s+commit\b/, 'run.git.commit'],
  [/\bgit\s+(status|diff|log|show|branch|blame)\b/, 'run.git.inspect'],
  [/\bgit\s+(checkout|switch|merge|rebase|pull|fetch|stash|reset|add)\b/, 'run.git.change'],
  [/\bgh\s+pr\s+create\b/, 'run.pr.create'],
  [
    /\b(vercel|netlify|fly|railway|wrangler)\b.*\b(deploy|--prod)\b|\bkubectl\s+apply\b|\bterraform\s+apply\b/,
    'run.deploy',
  ],
  [/^\s*(ls|cat|head|tail|find|tree|pwd|wc|stat|file|which|du)\b/, 'run.look'],
  [/^\s*(grep|rg|ag)\b/, 'run.search'],
  [
    /\b(psql|mysql|sqlite3|mongosh|redis-cli)\b|\bprisma\s+(migrate|db)\b|\bdrizzle-kit\b/,
    'run.database',
  ],
  [/\b(curl|wget|http)\b/, 'run.request'],
  [/\bdocker(\s+compose)?\b/, 'run.docker'],
];

export function describeCommand(command: string): Phrase {
  for (const [pattern, key] of COMMANDS) {
    if (pattern.test(command)) return { key };
  }
  return { key: 'run.command' };
}

const WORK: Record<ToolKind, WorkType> = {
  read: 'reading',
  search: 'searching',
  edit: 'editing',
  write: 'editing',
  delete: 'editing',
  execute: 'running',
  web_fetch: 'browsing',
  web_search: 'browsing',
  plan: 'planning',
  delegate: 'delegating',
  ask: 'asking',
  mcp: 'running',
  other: 'running',
};

/** `mcp__github__create_issue` → { server: 'github', tool: 'create issue' } */
export function parseMcpName(name: string): { server: string; tool: string } {
  const parts = name.split('__');
  if (parts.length >= 3 && parts[0] === 'mcp') {
    return { server: parts[1]!, tool: parts.slice(2).join(' ').replace(/[_-]+/g, ' ') };
  }
  return { server: name, tool: name.replace(/[_-]+/g, ' ') };
}

/** Says what a tool call is doing, using only its name, kind and input. No model involved. */
export function describeTool(
  kind: ToolKind,
  name: string,
  input: Input,
  cwd?: string,
): Description {
  const work = WORK[kind];
  const file = fileOf(input);
  const shown = file ? displayPath(file, cwd) : undefined;

  switch (kind) {
    case 'read':
      return shown
        ? {
            work,
            phrase: { key: 'read.file', params: { file: basename(shown) } },
            facts: [{ label: 'file', value: shown }],
          }
        : { work, phrase: { key: 'read.something' }, facts: [] };
    case 'search': {
      const query = str(input, 'pattern', 'query', 'q', 'glob', 'regex');
      return {
        work,
        phrase: query ? { key: 'search.for', params: { query } } : { key: 'search.something' },
        facts: [
          ...(query ? [{ label: 'pattern', value: query } as Fact] : []),
          ...(shown ? [{ label: 'path', value: shown } as Fact] : []),
        ],
      };
    }
    case 'edit':
    case 'write':
    case 'delete': {
      const key = kind === 'edit' ? 'edit.file' : kind === 'write' ? 'write.file' : 'delete.file';
      return shown
        ? {
            work,
            phrase: { key, params: { file: basename(shown) } },
            facts: [{ label: 'file', value: shown }],
          }
        : { work, phrase: { key: `${kind}.something` }, facts: [] };
    }
    case 'execute': {
      const command = commandOf(input);
      return {
        work,
        phrase: command ? describeCommand(command) : { key: 'run.command' },
        facts: command ? [{ label: 'command', value: command }] : [],
      };
    }
    case 'web_fetch': {
      const url = str(input, 'url', 'uri', 'href');
      return {
        work,
        phrase: url
          ? { key: 'web.read', params: { site: hostOf(url) } }
          : { key: 'web.read.something' },
        facts: url ? [{ label: 'url', value: url }] : [],
      };
    }
    case 'web_search': {
      const query = str(input, 'query', 'q', 'search_query');
      return {
        work,
        phrase: query ? { key: 'web.search', params: { query } } : { key: 'web.search.something' },
        facts: query ? [{ label: 'query', value: query }] : [],
      };
    }
    case 'plan':
      return { work, phrase: { key: 'plan.update' }, facts: [] };
    case 'delegate': {
      const task = str(input, 'description', 'task', 'title', 'prompt');
      return {
        work,
        phrase: task
          ? { key: 'delegate.task', params: { task: clip(task, 80) } }
          : { key: 'delegate.something' },
        facts: task ? [{ label: 'task', value: clip(task, 240) }] : [],
      };
    }
    case 'ask':
      return { work, phrase: { key: 'ask.you' }, facts: [] };
    case 'mcp': {
      const { server, tool } = parseMcpName(name);
      return {
        work,
        phrase: { key: 'mcp.use', params: { server, tool } },
        facts: [{ label: 'tool', value: name }],
      };
    }
    default:
      return {
        work,
        phrase: { key: 'tool.use', params: { tool: name } },
        facts: [{ label: 'tool', value: name }],
      };
  }
}

export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

/** Plural phrase used when similar consecutive beats merge. */
export function mergedPhrase(work: WorkType, count: number): Phrase | undefined {
  if (work === 'reading') return { key: 'read.files', params: { count } };
  if (work === 'searching') return { key: 'search.many', params: { count } };
  return undefined;
}
