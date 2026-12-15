import type {
  AgentEventInput,
  Capabilities,
  Command,
  CommandResult,
  DistributiveOmit,
  ToolKind,
} from '@aiview/protocol';

type Emit = DistributiveOmit<AgentEventInput, 'sessionId' | 'ts'>;

import type { Connector, ConnectorContext } from './connector';

type Step =
  | { wait: number; emit: Emit }
  | {
      wait: number;
      tool: {
        name: string;
        kind: ToolKind;
        input: Record<string, unknown>;
        ok?: boolean;
        output?: string;
        takes?: number;
        agentId?: string;
      };
    }
  | {
      wait: number;
      approval: {
        name: string;
        kind: ToolKind;
        input: Record<string, unknown>;
        takes?: number;
        onDenied: string;
      };
    }
  | { wait: number; blocked: { name: string; kind: ToolKind; input: Record<string, unknown> } };

interface Script {
  id: string;
  startAfter: number;
  steps: Step[];
}

const shop = '/Users/you/projects/bloom-shop';

const SCRIPTS: Script[] = [
  {
    id: 'bloom-shop',
    startAfter: 0,
    steps: [
      {
        wait: 0,
        emit: {
          type: 'session.started',
          source: { connector: 'demo', agent: 'Claude Code' },
          cwd: shop,
          title: 'bloom-shop',
          model: 'claude-opus',
        },
      },
      {
        wait: 300,
        emit: {
          type: 'turn.started',
          prompt: 'Add a newsletter signup to the homepage and save the emails to the database.',
        },
      },
      {
        wait: 900,
        emit: {
          type: 'reasoning',
          text: 'The homepage is a Next.js page. I need a form component, an API route, and a table for subscribers. Let me look at how the project is organized first.',
        },
      },
      {
        wait: 700,
        tool: {
          name: 'Read',
          kind: 'read',
          input: { file_path: `${shop}/app/page.tsx` },
          takes: 350,
        },
      },
      {
        wait: 250,
        tool: {
          name: 'Read',
          kind: 'read',
          input: { file_path: `${shop}/prisma/schema.prisma` },
          takes: 300,
        },
      },
      {
        wait: 250,
        tool: {
          name: 'Read',
          kind: 'read',
          input: { file_path: `${shop}/app/api/contact/route.ts` },
          takes: 320,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'Grep',
          kind: 'search',
          input: { pattern: 'email', path: `${shop}/app` },
          takes: 400,
        },
      },
      {
        wait: 700,
        tool: {
          name: 'TodoWrite',
          kind: 'plan',
          input: {
            todos: ['Add Subscriber table', 'Create signup API', 'Build the form', 'Test it'],
          },
          takes: 200,
        },
      },
      {
        wait: 900,
        tool: {
          name: 'Edit',
          kind: 'edit',
          input: { file_path: `${shop}/prisma/schema.prisma` },
          takes: 700,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'Bash',
          kind: 'execute',
          input: { command: 'npx prisma migrate dev --name add-subscribers' },
          takes: 1600,
          output: 'Applied migration 20261215_add_subscribers',
        },
      },
      {
        wait: 700,
        tool: {
          name: 'Write',
          kind: 'write',
          input: { file_path: `${shop}/app/api/newsletter/route.ts` },
          takes: 900,
        },
      },
      {
        wait: 600,
        tool: {
          name: 'Write',
          kind: 'write',
          input: { file_path: `${shop}/components/NewsletterForm.tsx` },
          takes: 1100,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'Edit',
          kind: 'edit',
          input: { file_path: `${shop}/app/page.tsx` },
          takes: 600,
        },
      },
      {
        wait: 700,
        tool: {
          name: 'Bash',
          kind: 'execute',
          input: { command: 'pnpm test newsletter' },
          takes: 2200,
          ok: false,
          output: '1 failed: rejects an invalid email address',
        },
      },
      {
        wait: 800,
        emit: {
          type: 'reasoning',
          text: 'The API accepts "not-an-email". I forgot to validate the address before saving it.',
        },
      },
      {
        wait: 700,
        tool: {
          name: 'Edit',
          kind: 'edit',
          input: { file_path: `${shop}/app/api/newsletter/route.ts` },
          takes: 700,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'Bash',
          kind: 'execute',
          input: { command: 'pnpm test newsletter' },
          takes: 2000,
          output: '4 passed',
        },
      },
      {
        wait: 500,
        tool: {
          name: 'Bash',
          kind: 'execute',
          input: { command: 'git commit -am "Add newsletter signup"' },
          takes: 500,
        },
      },
      {
        wait: 600,
        approval: {
          name: 'Bash',
          kind: 'execute',
          input: { command: 'git push origin main' },
          takes: 1400,
          onDenied:
            'Understood. The changes are saved on this computer only; nothing was uploaded.',
        },
      },
      {
        wait: 700,
        emit: {
          type: 'message',
          text: 'The homepage now has a newsletter signup. Emails are checked and saved to a new Subscribers table, and all four tests pass.',
        },
      },
      {
        wait: 200,
        emit: {
          type: 'usage',
          inputTokens: 48200,
          outputTokens: 6100,
          cachedTokens: 31000,
          costUsd: 0.42,
        },
      },
      { wait: 100, emit: { type: 'turn.ended', stop: 'completed' } },
    ],
  },
  {
    id: 'pricing-research',
    startAfter: 1400,
    steps: [
      {
        wait: 0,
        emit: {
          type: 'session.started',
          source: { connector: 'demo', agent: 'Codex', harness: 'T3 Code' },
          cwd: '/Users/you/projects/pricing-research',
          title: 'pricing-research',
          model: 'gpt-codex',
        },
      },
      {
        wait: 300,
        emit: {
          type: 'turn.started',
          prompt:
            'Compare what three email providers charge for 10,000 subscribers and write me a short report.',
        },
      },
      {
        wait: 1000,
        tool: {
          name: 'web_search',
          kind: 'web_search',
          input: { query: 'email marketing pricing 10000 subscribers' },
          takes: 1300,
        },
      },
      {
        wait: 600,
        tool: {
          name: 'web_fetch',
          kind: 'web_fetch',
          input: { url: 'https://www.mailerlite.com/pricing' },
          takes: 1500,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'web_fetch',
          kind: 'web_fetch',
          input: { url: 'https://resend.com/pricing' },
          takes: 1400,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'web_fetch',
          kind: 'web_fetch',
          input: { url: 'https://www.brevo.com/pricing/' },
          takes: 1700,
        },
      },
      {
        wait: 900,
        emit: {
          type: 'reasoning',
          text: 'Two of the three charge per subscriber and one per email sent. To compare fairly I should assume four emails a month.',
        },
      },
      {
        wait: 900,
        tool: {
          name: 'apply_patch',
          kind: 'write',
          input: { path: '/Users/you/projects/pricing-research/report.md' },
          takes: 1800,
        },
      },
      {
        wait: 700,
        emit: {
          type: 'message',
          text: 'Report written to report.md. For 10,000 subscribers and four emails a month, the cheapest option is about a third of the most expensive one.',
        },
      },
      {
        wait: 200,
        emit: {
          type: 'usage',
          inputTokens: 21400,
          outputTokens: 2900,
          cachedTokens: 0,
          costUsd: 0.11,
        },
      },
      { wait: 100, emit: { type: 'turn.ended', stop: 'completed' } },
    ],
  },
  {
    id: 'assets-cleanup',
    startAfter: 3200,
    steps: [
      {
        wait: 0,
        emit: {
          type: 'session.started',
          source: { connector: 'demo', agent: 'Grok Build', harness: 'Orca' },
          cwd: '/Users/you/projects/portfolio',
          title: 'portfolio',
          model: 'grok-code',
        },
      },
      {
        wait: 300,
        emit: { type: 'turn.started', prompt: 'Remove the images nobody uses anymore.' },
      },
      {
        wait: 900,
        tool: {
          name: 'shell',
          kind: 'execute',
          input: { command: 'ls public/images' },
          takes: 400,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'grep',
          kind: 'search',
          input: { pattern: '\\.(png|jpg|webp)', path: '/Users/you/projects/portfolio/src' },
          takes: 700,
        },
      },
      {
        wait: 600,
        emit: {
          type: 'subagent.started',
          agentId: 'helper-1',
          label: 'Helper',
          task: 'Check which images each page uses',
        },
      },
      {
        wait: 300,
        tool: {
          name: 'read_file',
          kind: 'read',
          input: { path: '/Users/you/projects/portfolio/src/pages/index.astro' },
          takes: 400,
          agentId: 'helper-1',
        },
      },
      {
        wait: 250,
        tool: {
          name: 'read_file',
          kind: 'read',
          input: { path: '/Users/you/projects/portfolio/src/pages/work.astro' },
          takes: 400,
          agentId: 'helper-1',
        },
      },
      { wait: 400, emit: { type: 'subagent.ended', agentId: 'helper-1', ok: true } },
      {
        wait: 800,
        blocked: {
          name: 'shell',
          kind: 'execute',
          input: { command: 'rm -rf ~/Pictures/old-exports' },
        },
      },
      {
        wait: 900,
        emit: {
          type: 'reasoning',
          text: 'That folder is outside the project, so I will leave it alone and only remove the unused files inside public/images.',
        },
      },
      {
        wait: 700,
        tool: {
          name: 'shell',
          kind: 'execute',
          input: { command: 'git rm public/images/hero-old.png public/images/team-2023.jpg' },
          takes: 600,
        },
      },
      {
        wait: 600,
        emit: {
          type: 'message',
          text: 'Removed two unused images from the project. I did not touch anything outside it.',
        },
      },
      { wait: 100, emit: { type: 'turn.ended', stop: 'completed' } },
    ],
  },
];

const CAPABILITIES: Capabilities = {
  pause: true,
  approve: true,
  editInput: false,
  steer: false,
  rewind: false,
};

interface Runner {
  script: Script;
  index: number;
  timer?: ReturnType<typeof setTimeout>;
  pending?: { approvalId: string; callId: string; step: Extract<Step, { approval: unknown }> };
  paused: boolean;
  calls: number;
}

export interface DemoOptions {
  /** 2 plays twice as fast. Tests use a large number. */
  speed?: number;
  now?: () => number;
}

/**
 * A scripted set of agents, so AIView has something to show before any real
 * agent is connected, and so screenshots and tests are reproducible. It
 * behaves like a real connector, including an approval that waits for you.
 */
export class DemoConnector implements Connector {
  readonly id = 'demo';
  readonly name = 'Demo';
  readonly capabilities = CAPABILITIES;
  private context: ConnectorContext | undefined;
  private runners: Runner[] = [];
  private readonly speed: number;
  private readonly now: () => number;

  constructor(options: DemoOptions = {}) {
    this.speed = options.speed ?? 1;
    this.now = options.now ?? Date.now;
  }

  start(context: ConnectorContext): void {
    this.context = context;
    this.runners = SCRIPTS.map((script) => ({ script, index: 0, paused: false, calls: 0 }));
    for (const runner of this.runners) this.schedule(runner, runner.script.startAfter);
  }

  stop(): void {
    for (const runner of this.runners) if (runner.timer) clearTimeout(runner.timer);
    this.runners = [];
    this.context = undefined;
  }

  async command(command: Command): Promise<CommandResult> {
    const runner = this.runners.find((r) => r.script.id === command.sessionId);
    if (!runner) return { ok: false, error: 'unknown_session' };
    switch (command.type) {
      case 'pause':
        runner.paused = true;
        if (runner.timer) clearTimeout(runner.timer);
        return { ok: true };
      case 'resume':
        if (runner.paused) {
          runner.paused = false;
          if (!runner.pending) this.schedule(runner, 200);
        }
        return { ok: true };
      case 'approve':
      case 'deny': {
        const pending = runner.pending;
        if (!pending || pending.approvalId !== command.approvalId)
          return { ok: false, error: 'unknown_approval' };
        runner.pending = undefined;
        const approved = command.type === 'approve';
        this.emit(runner, {
          type: 'approval.resolved',
          approvalId: pending.approvalId,
          decision: approved ? 'approved' : 'denied',
          by: 'user',
        });
        const { name, kind, input, takes, onDenied } = pending.step.approval;
        if (approved) {
          this.emit(runner, { type: 'tool.started', callId: pending.callId, name, kind, input });
          this.later(runner, takes ?? 800, () => {
            this.emit(runner, { type: 'tool.finished', callId: pending.callId, ok: true });
            this.next(runner);
          });
        } else {
          this.emit(runner, { type: 'message', text: onDenied });
          this.next(runner);
        }
        return { ok: true };
      }
      default:
        return { ok: false, error: 'unsupported' };
    }
  }

  private schedule(runner: Runner, delay: number): void {
    this.later(runner, delay, () => this.run(runner));
  }

  private later(runner: Runner, delay: number, fn: () => void): void {
    runner.timer = setTimeout(fn, delay / this.speed);
  }

  private next(runner: Runner): void {
    runner.index++;
    if (runner.paused) return;
    const step = runner.script.steps[runner.index];
    if (step) this.schedule(runner, step.wait);
  }

  private run(runner: Runner): void {
    const step = runner.script.steps[runner.index];
    if (!step || !this.context) return;

    if ('emit' in step) {
      this.emit(runner, step.emit);
      this.next(runner);
    } else if ('tool' in step) {
      const callId = `call-${++runner.calls}`;
      const { name, kind, input, ok = true, output, takes = 500, agentId } = step.tool;
      this.emit(runner, { type: 'tool.started', callId, name, kind, input, agentId });
      this.later(runner, takes, () => {
        this.emit(runner, { type: 'tool.finished', callId, ok, output, agentId });
        this.next(runner);
      });
    } else if ('approval' in step) {
      const callId = `call-${++runner.calls}`;
      const approvalId = `approval-${runner.calls}`;
      runner.pending = { approvalId, callId, step };
      const { name, kind, input } = step.approval;
      this.emit(runner, { type: 'approval.requested', approvalId, callId, name, kind, input });
    } else {
      // Forbidden by policy: stopped before it runs, with no one asked.
      const callId = `call-${++runner.calls}`;
      const approvalId = `approval-${runner.calls}`;
      const { name, kind, input } = step.blocked;
      this.emit(runner, { type: 'approval.requested', approvalId, callId, name, kind, input });
      this.emit(runner, {
        type: 'approval.resolved',
        approvalId,
        decision: 'denied',
        by: 'policy',
      });
      this.next(runner);
    }
  }

  private emit(runner: Runner, event: Emit): void {
    this.context?.emit({
      ...event,
      sessionId: runner.script.id,
      ts: this.now(),
    } as AgentEventInput);
  }
}
