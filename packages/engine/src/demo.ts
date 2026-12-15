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
import { MORE_SCRIPTS } from './demo-more';

export type Step =
  | { wait: number; emit: Emit }
  | {
      wait: number;
      tool: {
        name: string;
        kind: ToolKind;
        input: Record<string, unknown>;
        ok?: boolean;
        output?: string;
        /** Output that arrives in pieces while the tool runs, ending with `output`. */
        stream?: string[];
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

export interface Script {
  id: string;
  startAfter: number;
  steps: Step[];
}

const shop = '/Users/you/projects/bloom-shop';

const ROUTE = `import { NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function POST(request: Request) {
  const { email } = await request.json();

  await db.subscriber.create({ data: { email } });

  return NextResponse.json({ ok: true });
}
`;

const FORM = `'use client';
import { useState } from 'react';

export function NewsletterForm() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);

  async function subscribe(event: React.FormEvent) {
    event.preventDefault();
    await fetch('/api/newsletter', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    setSent(true);
  }

  if (sent) return <p>Thanks! Check your inbox.</p>;

  return (
    <form onSubmit={subscribe}>
      <input
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder="you@example.com"
      />
      <button type="submit">Subscribe</button>
    </form>
  );
}
`;

const TESTS_HEAD = ' RUN  v5.0.2 /Users/you/projects/bloom-shop\n\n';
const TESTS_FAILING = [
  TESTS_HEAD,
  ' ✓ saves a new subscriber 41ms\n',
  ' ✓ answers with ok 12ms\n',
  ' × rejects an invalid email address 9ms\n   → expected 200 to be 400\n',
  ' ✓ does not save the same email twice 18ms\n',
  '\n Test Files  1 failed (1)\n      Tests  1 failed | 3 passed (4)\n   Duration  1.84s\n',
];
const TESTS_PASSING = [
  TESTS_HEAD,
  ' ✓ saves a new subscriber 39ms\n',
  ' ✓ answers with ok 11ms\n',
  ' ✓ rejects an invalid email address 8ms\n',
  ' ✓ does not save the same email twice 17ms\n',
  '\n Test Files  1 passed (1)\n      Tests  4 passed (4)\n   Duration  1.71s\n',
];

const research = '/Users/you/projects/pricing-research';
const REPORT = `# Email providers for 10,000 subscribers

Assuming four emails a month (40,000 emails).

| Provider  | Charges by  | Monthly cost |
| --------- | ----------- | ------------ |
| Postbird  | subscribers | $54          |
| Sendwell  | emails sent | $20          |
| Lettercraft | subscribers | $65        |

Sendwell is the cheapest at this volume because it charges for
emails sent rather than for the size of the list.
`;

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
          output: [
            'app/api/contact/route.ts:6:  const { name, email, message } = await request.json();',
            'app/contact/page.tsx:14:        <input type="email" name="email" required />',
            'app/account/page.tsx:22:      <p>Signed in as {user.email}</p>',
          ].join('\n'),
        },
      },
      {
        wait: 700,
        tool: {
          name: 'TodoWrite',
          kind: 'plan',
          input: {
            todos: [
              { content: 'Add a Subscriber table', status: 'in_progress' },
              { content: 'Create the signup address', status: 'pending' },
              { content: 'Build the form', status: 'pending' },
              { content: 'Test it', status: 'pending' },
            ],
          },
          takes: 200,
        },
      },
      {
        wait: 900,
        tool: {
          name: 'Edit',
          kind: 'edit',
          input: {
            file_path: `${shop}/prisma/schema.prisma`,
            old_string: '  createdAt DateTime @default(now())\n}\n',
            new_string:
              '  createdAt DateTime @default(now())\n}\n\nmodel Subscriber {\n  id        Int      @id @default(autoincrement())\n  email     String   @unique\n  createdAt DateTime @default(now())\n}\n',
          },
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
          output:
            'Applying migration `20261215_add_subscribers`\n\nYour database is now in sync with your schema.',
        },
      },
      {
        wait: 300,
        tool: {
          name: 'TodoWrite',
          kind: 'plan',
          input: {
            todos: [
              { content: 'Add a Subscriber table', status: 'completed' },
              { content: 'Create the signup address', status: 'in_progress' },
              { content: 'Build the form', status: 'pending' },
              { content: 'Test it', status: 'pending' },
            ],
          },
          takes: 150,
        },
      },
      {
        wait: 700,
        tool: {
          name: 'Write',
          kind: 'write',
          input: { file_path: `${shop}/app/api/newsletter/route.ts`, content: ROUTE },
          takes: 900,
        },
      },
      {
        wait: 300,
        tool: {
          name: 'TodoWrite',
          kind: 'plan',
          input: {
            todos: [
              { content: 'Add a Subscriber table', status: 'completed' },
              { content: 'Create the signup address', status: 'completed' },
              { content: 'Build the form', status: 'in_progress' },
              { content: 'Test it', status: 'pending' },
            ],
          },
          takes: 150,
        },
      },
      {
        wait: 600,
        tool: {
          name: 'Write',
          kind: 'write',
          input: { file_path: `${shop}/components/NewsletterForm.tsx`, content: FORM },
          takes: 1100,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'Edit',
          kind: 'edit',
          input: {
            file_path: `${shop}/app/page.tsx`,
            old_string: '      <FeaturedProducts />\n    </main>',
            new_string: '      <FeaturedProducts />\n      <NewsletterForm />\n    </main>',
          },
          takes: 600,
        },
      },
      {
        wait: 300,
        tool: {
          name: 'TodoWrite',
          kind: 'plan',
          input: {
            todos: [
              { content: 'Add a Subscriber table', status: 'completed' },
              { content: 'Create the signup address', status: 'completed' },
              { content: 'Build the form', status: 'completed' },
              { content: 'Test it', status: 'in_progress' },
            ],
          },
          takes: 150,
        },
      },
      {
        wait: 700,
        tool: {
          name: 'Bash',
          kind: 'execute',
          input: { command: 'pnpm test newsletter' },
          takes: 2600,
          ok: false,
          stream: TESTS_FAILING,
          output: TESTS_FAILING.join(''),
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
          input: {
            file_path: `${shop}/app/api/newsletter/route.ts`,
            old_string: '  const { email } = await request.json();\n\n  await db.subscriber.create',
            new_string:
              "  const { email } = await request.json();\n\n  if (typeof email !== 'string' || !/^\\S+@\\S+\\.\\S+$/.test(email)) {\n    return NextResponse.json({ error: 'Invalid email' }, { status: 400 });\n  }\n\n  await db.subscriber.create",
          },
          takes: 700,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'Bash',
          kind: 'execute',
          input: { command: 'pnpm test newsletter' },
          takes: 2400,
          stream: TESTS_PASSING,
          output: TESTS_PASSING.join(''),
        },
      },
      {
        wait: 300,
        tool: {
          name: 'TodoWrite',
          kind: 'plan',
          input: {
            todos: [
              { content: 'Add a Subscriber table', status: 'completed' },
              { content: 'Create the signup address', status: 'completed' },
              { content: 'Build the form', status: 'completed' },
              { content: 'Test it', status: 'completed' },
            ],
          },
          takes: 150,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'Bash',
          kind: 'execute',
          input: { command: 'git commit -am "Add newsletter signup"' },
          takes: 500,
          output:
            '[main 4f2a91c] Add newsletter signup\n 4 files changed, 58 insertions(+), 1 deletion(-)',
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
          cwd: research,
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
          takes: 1500,
          output: JSON.stringify([
            {
              title: 'Postbird pricing: plans for every list size',
              url: 'https://postbird.example/pricing',
              snippet:
                'Plans priced by number of subscribers. Unlimited emails on every paid plan.',
            },
            {
              title: 'Sendwell: pay for the emails you send',
              url: 'https://sendwell.example/pricing',
              snippet: 'No charge for contacts. Pay per thousand emails, with volume discounts.',
            },
            {
              title: 'Lettercraft plans and pricing',
              url: 'https://lettercraft.example/pricing',
              snippet: 'Simple monthly plans based on the size of your audience.',
            },
            {
              title: 'How email providers charge: subscribers vs. sends',
              url: 'https://inboxnotes.example/guides/pricing-models',
              snippet: 'The two pricing models explained, and when each one is cheaper.',
            },
          ]),
        },
      },
      {
        wait: 600,
        tool: {
          name: 'web_fetch',
          kind: 'web_fetch',
          input: { url: 'https://postbird.example/pricing' },
          takes: 1500,
          output:
            '# Postbird pricing\n\nChoose a plan by the number of subscribers on your list. Every paid plan sends unlimited emails.\n\n## Plans\n\n| Subscribers | Monthly price |\n| --- | --- |\n| Up to 1,000 | $9 |\n| Up to 5,000 | $32 |\n| Up to 10,000 | $54 |\n| Up to 25,000 | $119 |\n\n## Included in every plan\n\n- Unlimited emails\n- Automation and welcome sequences\n- Landing pages and signup forms\n- Email support\n\n## Questions\n\nYou can change or cancel your plan at any time. If your list grows past the limit of your plan, you move to the next one at the start of the following month.',
        },
      },
      {
        wait: 500,
        tool: {
          name: 'web_fetch',
          kind: 'web_fetch',
          input: { url: 'https://sendwell.example/pricing' },
          takes: 1400,
          output:
            '# Sendwell pricing\n\nContacts are free. You pay for what you send.\n\n## How it works\n\n- $20 a month covers 50,000 emails\n- Each extra thousand emails costs $0.90\n- No limit on the number of contacts you store\n\n> Sending four emails a month to 10,000 people is 40,000 emails, which fits in the $20 plan.\n\n## What is not included\n\nDedicated sending addresses and priority support are paid add-ons.',
        },
      },
      {
        wait: 500,
        tool: {
          name: 'web_fetch',
          kind: 'web_fetch',
          input: { url: 'https://lettercraft.example/pricing' },
          takes: 1700,
          output:
            '# Lettercraft plans\n\nPlans follow the size of your audience.\n\n| Plan | Subscribers | Monthly price |\n| --- | --- | --- |\n| Starter | Up to 2,500 | $19 |\n| Growth | Up to 10,000 | $65 |\n| Scale | Up to 50,000 | $210 |\n\nAll plans include templates and scheduling. The Growth plan adds audience segments and A/B testing.',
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
          input: { path: `${research}/report.md`, content: REPORT },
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
          output: 'hero-old.png\nhero.webp\nlogo.svg\nteam-2023.jpg\nteam.webp',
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
          output: "rm 'public/images/hero-old.png'\nrm 'public/images/team-2023.jpg'",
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
  /** Also play the sessions that show the other kinds of work: design, a game, automations, a crew. */
  extra?: boolean;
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
  private readonly scripts: Script[];
  private readonly now: () => number;

  constructor(options: DemoOptions = {}) {
    this.speed = options.speed ?? 1;
    this.scripts = options.extra ? [...SCRIPTS, ...MORE_SCRIPTS] : SCRIPTS;
    this.now = options.now ?? Date.now;
  }

  start(context: ConnectorContext): void {
    this.context = context;
    this.runners = this.scripts.map((script) => ({ script, index: 0, paused: false, calls: 0 }));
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
        this.emit(runner, { type: 'session.paused', paused: true });
        return { ok: true };
      case 'resume':
        if (runner.paused) {
          runner.paused = false;
          this.emit(runner, { type: 'session.paused', paused: false });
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
      const { name, kind, input, ok = true, output, stream = [], takes = 500, agentId } = step.tool;
      this.emit(runner, { type: 'tool.started', callId, name, kind, input, agentId });
      const pace = takes / (stream.length + 1);
      const tick = (at: number) => {
        this.later(runner, pace, () => {
          const chunk = stream[at];
          if (chunk === undefined) {
            this.emit(runner, { type: 'tool.finished', callId, ok, output, agentId });
            this.next(runner);
            return;
          }
          this.emit(runner, { type: 'tool.progress', callId, output: chunk, agentId });
          tick(at + 1);
        });
      };
      tick(0);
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
