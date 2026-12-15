import type { ToolKind } from '@aiview/protocol';

const KINDS: Record<string, ToolKind> = {
  Read: 'read',
  NotebookRead: 'read',
  Glob: 'search',
  Grep: 'search',
  LS: 'search',
  ToolSearch: 'search',
  Edit: 'edit',
  MultiEdit: 'edit',
  NotebookEdit: 'edit',
  Write: 'write',
  Bash: 'execute',
  WebFetch: 'web_fetch',
  WebSearch: 'web_search',
  TodoWrite: 'plan',
  TaskCreate: 'plan',
  TaskUpdate: 'plan',
  EnterPlanMode: 'plan',
  ExitPlanMode: 'plan',
  Task: 'delegate',
  Agent: 'delegate',
  AskUserQuestion: 'ask',
};

/** Maps a Claude Code tool name onto AIView's vocabulary. Unknown tools stay visible as "other". */
export function toolKind(name: string): ToolKind {
  if (name.startsWith('mcp__')) return 'mcp';
  return KINDS[name] ?? 'other';
}
