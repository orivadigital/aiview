import type { Risk, RiskTier, ToolKind } from '@aiview/protocol';
import { commandOf, fileOf, parseMcpName } from './describe';

type Input = Record<string, unknown>;

const SECRET_FILE =
  /(^|[\\/])(\.env(\.[\w.-]+)?|id_(rsa|ed25519|ecdsa)|[\w.-]*\.(pem|key|p12|pfx)|credentials(\.json)?|\.npmrc|\.netrc|\.pgpass)$/i;
const SECRET_OK = /\.env\.(example|sample|template)$/i;

export function isSecretPath(path: string): boolean {
  return SECRET_FILE.test(path) && !SECRET_OK.test(path);
}

function isOutside(path: string, cwd?: string): boolean {
  if (!cwd) return false;
  const absolute = path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('~');
  if (!absolute) return path.startsWith('..');
  return !(path === cwd || path.startsWith(`${cwd}/`) || path.startsWith(`${cwd}\\`));
}

/** [tier, reason code, pattern]. The highest matching tier wins; all reasons are kept. */
const COMMAND_RULES: ReadonlyArray<[RiskTier, string, RegExp]> = [
  [
    4,
    'reads_secrets',
    /\b(cat|less|more|head|tail|bat|type|cp|scp|curl[^|]*-d\s*@)\s+[^|;&]*(\.env\b(?!\.(example|sample|template))|id_(rsa|ed25519)\b|\.pem\b)/i,
  ],
  [3, 'runs_remote_script', /\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(ba|z|k)?sh\b/],
  [3, 'deletes_files', /\brm\s+(-\w*\s+)*-\w*[rRf]/],
  [3, 'force_push', /\bgit\s+push\b.*(--force(?!-with-lease)\b|\s-f\b|--force-with-lease\b)/],
  [3, 'discards_work', /\bgit\s+(reset\s+--hard|clean\s+-\w*f|checkout\s+--\s+\.|restore\s+\.)/],
  [3, 'admin_rights', /\b(sudo|doas|runas)\b/],
  [3, 'changes_permissions', /\b(chmod\s+(-R\s+)?(777|a\+w)|chown\s+-R)\b/],
  [
    3,
    'destroys_data',
    /\b(drop\s+(table|database|schema)|truncate\s+table|delete\s+from\s+\w+\s*(;|$))/i,
  ],
  [
    3,
    'destroys_data',
    /\b(prisma\s+migrate\s+reset|db\s+push\s+--force-reset|terraform\s+destroy|kubectl\s+delete)\b/,
  ],
  [
    3,
    'deploys',
    /\b(vercel\b.*--prod|netlify\s+deploy\b.*--prod|fly\s+deploy|wrangler\s+deploy|kubectl\s+apply|terraform\s+apply|railway\s+up)\b/,
  ],
  [
    3,
    'publishes',
    /\b((npm|pnpm|yarn)\s+publish|cargo\s+publish|twine\s+upload|docker\s+push|gh\s+release\s+create)\b/,
  ],
  [3, 'raw_disk', /\b(dd\s+if=|mkfs|diskutil\s+erase|format\s+[A-Za-z]:)/],
  [2, 'pushes_code', /\bgit\s+push\b/],
  [2, 'opens_pull_request', /\bgh\s+(pr|issue)\s+(create|merge|close|comment)\b/],
  [
    2,
    'sends_data',
    /\b(curl|wget|http)\b.*(\s-X\s*(POST|PUT|PATCH|DELETE)\b|\s(-d|--data\S*|-F|--form)\s)/i,
  ],
  [2, 'remote_machine', /\b(ssh|scp|rsync\s+.*:)\b/],
  [2, 'sends_message', /\b(mail|sendmail|mutt)\b|\bslack\b.*\bchat\b/],
];

/** True when a recursive delete points at the home folder, the disk root, or outside the project. */
function wipesOutside(command: string, cwd?: string): boolean {
  for (const part of command.split(/&&|\|\||;|\|/)) {
    const tokens = part.trim().split(/\s+/);
    const rm = tokens.findIndex((token) => token === 'rm' || token.endsWith('/rm'));
    if (rm === -1) continue;
    const args = tokens.slice(rm + 1);
    if (!args.some((arg) => /^-\w*[rR]/.test(arg) || arg === '--recursive')) continue;
    for (const raw of args) {
      if (raw.startsWith('-')) continue;
      const target = raw.replace(/^['"]|['"]$/g, '');
      if (/^(~|\$HOME|\$\{HOME\})(\/|$)/.test(target) || /^\/\*?$/.test(target)) return true;
      if (/^(\/|[A-Za-z]:[\\/])/.test(target) && isOutside(target, cwd)) return true;
    }
  }
  return false;
}

const MCP_READ = /^(get|list|search|read|fetch|query|find|describe|view|show|lookup|check|count)\b/;
const MCP_DESTRUCTIVE = /\b(delete|remove|drop|destroy|purge|erase|revoke)\b/;
const MCP_MONEY = /\b(pay|charge|refund|transfer|purchase|buy|invoice)\b/;

const tier1: Risk = { tier: 1, reasons: [] };

/**
 * Grades an action before it happens, from its shape alone. Deterministic on
 * purpose: the gate that decides what needs a person cannot be talked out of it.
 */
export function assessRisk(kind: ToolKind, name: string, input: Input, cwd?: string): Risk {
  const file = fileOf(input);

  switch (kind) {
    case 'read':
      return file && isSecretPath(file) ? { tier: 4, reasons: ['reads_secrets'] } : tier1;
    case 'edit':
    case 'write': {
      if (file && isSecretPath(file)) return { tier: 3, reasons: ['touches_secrets'] };
      if (file && isOutside(file, cwd)) return { tier: 3, reasons: ['outside_workspace'] };
      return tier1;
    }
    case 'delete':
      return { tier: 3, reasons: ['deletes_files'] };
    case 'execute': {
      const command = commandOf(input);
      if (!command) return tier1;
      let tier: RiskTier = 1;
      const reasons: string[] = [];
      if (wipesOutside(command, cwd)) {
        tier = 4;
        reasons.push('wipes_outside_workspace');
      }
      for (const [ruleTier, reason, pattern] of COMMAND_RULES) {
        if (!pattern.test(command)) continue;
        if (ruleTier > tier) tier = ruleTier;
        if (!reasons.includes(reason)) reasons.push(reason);
      }
      return { tier, reasons };
    }
    case 'mcp': {
      const { tool } = parseMcpName(name);
      if (MCP_MONEY.test(tool)) return { tier: 3, reasons: ['moves_money'] };
      if (MCP_DESTRUCTIVE.test(tool)) return { tier: 3, reasons: ['destroys_data'] };
      if (MCP_READ.test(tool)) return tier1;
      return { tier: 2, reasons: ['external_effect'] };
    }
    default:
      return tier1;
  }
}
