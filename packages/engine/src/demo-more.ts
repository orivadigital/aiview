import type { Script } from './demo';

const site = '/Users/you/projects/studio-site';
const sales = '/Users/you/projects/corner-bakery';
const game = '/Users/you/projects/star-hopper';
const help = '/Users/you/projects/help-center';

const THEME = `:root {
  --paper: #fbf6ee;
  --ink: #2a2420;
  --clay: #c8553d;
  --moss: #5b7b5a;
  --honey: #f2b84b;
  --line: #e6dccb;
}

body {
  background: var(--paper);
  color: var(--ink);
  font-family: "Fraunces", Georgia, serif;
}

.button {
  background: #c8553d;
  color: #fbf6ee;
  border-radius: 999px;
  font-family: "Inter", sans-serif;
}

.button:hover {
  background: #a9432e;
}
`;

const HERO = `export function Hero() {
  return (
    <section className="hero">
      <p className="eyebrow">Ceramics, made slowly</p>
      <h1>Things for the table that last a lifetime.</h1>
      <a className="button" href="/shop">See the collection</a>
    </section>
  );
}
`;

const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <circle cx="32" cy="32" r="30" fill="#fbf6ee" stroke="#2a2420" stroke-width="2"/>
  <path d="M18 40c4-14 24-14 28 0" fill="none" stroke="#c8553d" stroke-width="4" stroke-linecap="round"/>
  <circle cx="32" cy="24" r="5" fill="#f2b84b"/>
</svg>
`;

const REPORT = `import { DatabaseSync } from 'node:sqlite';
import { sendMail } from './mail.mjs';

const db = new DatabaseSync('bakery.db');

export function lastWeek() {
  return db
    .prepare("select count(*) as orders, sum(total) as revenue from orders where created_at > date('now', '-7 day')")
    .get();
}

const { orders, revenue } = lastWeek();
await sendMail({
  subject: 'Last week at the bakery',
  text: \`\${orders} orders, \${revenue} in sales.\`,
});
`;

const WORKFLOW = `name: Weekly sales report

on:
  schedule:
    - cron: "0 11 * * 1"
  workflow_dispatch:

jobs:
  report:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Install what the script needs
        run: npm ci
      - name: Count last week's orders
        run: node scripts/report.mjs
      - name: Send the email
        run: node scripts/send.mjs
`;

const PLAY = `import Phaser from 'phaser';
import { Fox } from '../Fox.js';
import { Star } from '../Star.js';

export class PlayScene extends Phaser.Scene {
  constructor() {
    super('play');
  }

  create() {
    this.fox = new Fox(this, 120, 300);
    this.stars = this.physics.add.group({ classType: Star, maxSize: 12 });
    this.cursors = this.input.keyboard.createCursorKeys();
    this.input.on('pointerdown', () => this.fox.jump());
    this.score = 0;
  }

  update() {
    if (this.cursors.space.isDown) this.fox.jump();
    if (this.fox.y > 640) this.scene.start('menu');
  }
}
`;

const MENU = `import Phaser from 'phaser';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('menu');
  }

  create() {
    this.add.text(240, 200, 'Star Hopper', { fontSize: 48 });
    this.input.keyboard.once('keydown-SPACE', () => this.scene.start('play'));
  }
}
`;

const FOX = `import Phaser from 'phaser';

export class Fox extends Phaser.Physics.Arcade.Sprite {
  constructor(scene, x, y) {
    super(scene, x, y, 'fox');
    scene.add.existing(this);
    scene.physics.add.existing(this);
  }

  jump() {
    if (this.body.touching.down) this.setVelocityY(-420);
  }
}
`;

const STAR = `import Phaser from 'phaser';

export class Star extends Phaser.Physics.Arcade.Sprite {
  constructor(scene, x, y) {
    super(scene, x, y, 'star');
  }
}
`;

const page = (title: string, body: string) => `# ${title}\n\n${body}\n`;

/**
 * Sessions that show the other kinds of work AIView has a stage for: how
 * something looks, things that run on their own, a game, and an agent with
 * several helpers at once.
 */
export const MORE_SCRIPTS: Script[] = [
  {
    id: 'studio-site',
    startAfter: 2600,
    steps: [
      {
        wait: 0,
        emit: {
          type: 'session.started',
          source: { connector: 'demo', agent: 'Gemini CLI' },
          cwd: site,
          title: 'studio-site',
          model: 'gemini-pro',
        },
      },
      {
        wait: 300,
        emit: {
          type: 'turn.started',
          prompt: 'Give the landing page a warmer, handmade look. Keep it simple.',
        },
      },
      {
        wait: 800,
        emit: {
          type: 'reasoning',
          text: 'Warm and handmade suggests off-white paper, a clay red for the one button that matters, and a serif with character for headings. I will set the colours in one place so the whole site follows.',
        },
      },
      {
        wait: 600,
        tool: {
          name: 'read_file',
          kind: 'read',
          input: { file_path: `${site}/src/components/Hero.tsx` },
          takes: 400,
        },
      },
      {
        wait: 700,
        tool: {
          name: 'write_file',
          kind: 'write',
          input: { file_path: `${site}/src/styles/theme.css`, content: THEME },
          takes: 700,
        },
      },
      {
        wait: 700,
        tool: {
          name: 'write_file',
          kind: 'write',
          input: { file_path: `${site}/src/components/Hero.tsx`, content: HERO },
          takes: 600,
        },
      },
      {
        wait: 600,
        tool: {
          name: 'write_file',
          kind: 'write',
          input: { file_path: `${site}/public/logo.svg`, content: LOGO },
          takes: 500,
        },
      },
      {
        wait: 600,
        tool: {
          name: 'run_shell_command',
          kind: 'execute',
          input: { command: 'cwebp -q 82 public/hero.jpg -o public/hero.webp' },
          takes: 900,
          output: 'Saving file public/hero.webp\nFile: 1600 x 900, 148 KB (was 1.2 MB)',
        },
      },
      {
        wait: 600,
        emit: {
          type: 'message',
          text: 'The page now uses a paper background, clay for the main button and a serif for headings. The hero photo is eight times lighter to load.',
        },
      },
      { wait: 100, emit: { type: 'turn.ended', stop: 'completed' } },
    ],
  },
  {
    id: 'corner-bakery',
    startAfter: 4200,
    steps: [
      {
        wait: 0,
        emit: {
          type: 'session.started',
          source: { connector: 'demo', agent: 'Codex' },
          cwd: sales,
          title: 'corner-bakery',
          model: 'gpt-codex',
        },
      },
      {
        wait: 300,
        emit: {
          type: 'turn.started',
          prompt: 'Email me how many orders we had and how much we sold, every Monday morning.',
        },
      },
      {
        wait: 700,
        tool: {
          name: 'update_plan',
          kind: 'plan',
          input: {
            todos: [
              { content: 'See how orders are stored', status: 'in_progress' },
              { content: 'Write the report', status: 'pending' },
              { content: 'Make it run every Monday', status: 'pending' },
            ],
          },
          takes: 150,
        },
      },
      {
        wait: 600,
        tool: {
          name: 'read_file',
          kind: 'read',
          input: { file_path: `${sales}/db/schema.sql` },
          takes: 400,
          output:
            'create table customers (\n  id integer primary key,\n  name text not null,\n  email text\n);\n\ncreate table orders (\n  id integer primary key,\n  customer_id integer references customers(id),\n  total numeric(10, 2) not null,\n  created_at text not null\n);\n',
        },
      },
      {
        wait: 600,
        tool: {
          name: 'shell',
          kind: 'execute',
          input: {
            command:
              "sqlite3 bakery.db \"select count(*), sum(total) from orders where created_at > date('now', '-7 day')\"",
          },
          takes: 500,
          output: '212|4830.50',
        },
      },
      {
        wait: 400,
        tool: {
          name: 'update_plan',
          kind: 'plan',
          input: {
            todos: [
              { content: 'See how orders are stored', status: 'completed' },
              { content: 'Write the report', status: 'in_progress' },
              { content: 'Make it run every Monday', status: 'pending' },
            ],
          },
          takes: 150,
        },
      },
      {
        wait: 600,
        tool: {
          name: 'shell',
          kind: 'execute',
          input: { command: 'npm install nodemailer' },
          takes: 900,
          output: 'added 1 package in 2s',
        },
      },
      {
        wait: 600,
        tool: {
          name: 'apply_patch',
          kind: 'write',
          input: { file_path: `${sales}/scripts/report.mjs`, content: REPORT },
          takes: 700,
        },
      },
      {
        wait: 400,
        tool: {
          name: 'update_plan',
          kind: 'plan',
          input: {
            todos: [
              { content: 'See how orders are stored', status: 'completed' },
              { content: 'Write the report', status: 'completed' },
              { content: 'Make it run every Monday', status: 'in_progress' },
            ],
          },
          takes: 150,
        },
      },
      {
        wait: 600,
        tool: {
          name: 'apply_patch',
          kind: 'write',
          input: { file_path: `${sales}/.github/workflows/weekly-report.yml`, content: WORKFLOW },
          takes: 700,
        },
      },
      {
        wait: 400,
        tool: {
          name: 'update_plan',
          kind: 'plan',
          input: {
            todos: [
              { content: 'See how orders are stored', status: 'completed' },
              { content: 'Write the report', status: 'completed' },
              { content: 'Make it run every Monday', status: 'completed' },
            ],
          },
          takes: 150,
        },
      },
      {
        wait: 500,
        emit: {
          type: 'message',
          text: [
            'The weekly report is set up. **Every Monday at 8 in the morning** you will get an email with last week’s orders and sales.',
            '',
            '### What I changed',
            '',
            '- Read how orders are stored in `db/schema.sql`, without changing it',
            '- Wrote `scripts/report.mjs`, which adds up the orders and sends the email',
            '- Scheduled it in `.github/workflows/weekly-report.yml`',
            '',
            '### What last week would have said',
            '',
            '| | Last week |',
            '| --- | --- |',
            '| Orders | 212 |',
            '| Sales | 4,830.50 |',
            '',
            'To try it now without waiting for Monday, run `node scripts/report.mjs`.',
          ].join('\n'),
        },
      },
      { wait: 100, emit: { type: 'turn.ended', stop: 'completed' } },
    ],
  },
  {
    id: 'star-hopper',
    startAfter: 5600,
    steps: [
      {
        wait: 0,
        emit: {
          type: 'session.started',
          source: { connector: 'demo', agent: 'Claude Code', harness: 'T3 Code' },
          cwd: game,
          title: 'star-hopper',
          model: 'claude-sonnet',
        },
      },
      {
        wait: 300,
        emit: {
          type: 'turn.started',
          prompt: 'Make a small game where a fox jumps from star to star. Space or a tap to jump.',
        },
      },
      {
        wait: 700,
        tool: {
          name: 'Write',
          kind: 'write',
          input: { file_path: `${game}/src/scenes/MenuScene.js`, content: MENU },
          takes: 500,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'Write',
          kind: 'write',
          input: { file_path: `${game}/src/Fox.js`, content: FOX },
          takes: 500,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'Write',
          kind: 'write',
          input: { file_path: `${game}/src/Star.js`, content: STAR },
          takes: 400,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'Write',
          kind: 'write',
          input: { file_path: `${game}/src/scenes/PlayScene.js`, content: PLAY },
          takes: 700,
        },
      },
      {
        wait: 500,
        tool: {
          name: 'Bash',
          kind: 'execute',
          input: {
            command:
              'magick art/fox-sheet.png -resize 64x64 public/assets/fox.png && magick art/star.png -resize 32x32 public/assets/star.png',
          },
          takes: 700,
        },
      },
      {
        wait: 500,
        emit: {
          type: 'message',
          text: 'The game opens on a title screen. Press space to start, then space or a tap makes the fox jump. Falling off the bottom takes you back to the title.',
        },
      },
      { wait: 100, emit: { type: 'turn.ended', stop: 'completed' } },
    ],
  },
  {
    id: 'help-center',
    startAfter: 7000,
    steps: [
      {
        wait: 0,
        emit: {
          type: 'session.started',
          source: { connector: 'demo', agent: 'Claude Code' },
          cwd: help,
          title: 'help-center',
          model: 'claude-opus',
        },
      },
      {
        wait: 300,
        emit: {
          type: 'turn.started',
          prompt: 'Write help pages for orders, refunds and shipping. Do the three at once.',
        },
      },
      {
        wait: 600,
        emit: {
          type: 'subagent.started',
          agentId: 'orders',
          label: 'Orders',
          task: 'Write the help page about orders',
        },
      },
      {
        wait: 150,
        emit: {
          type: 'subagent.started',
          agentId: 'refunds',
          label: 'Refunds',
          task: 'Write the help page about refunds',
        },
      },
      {
        wait: 150,
        emit: {
          type: 'subagent.started',
          agentId: 'shipping',
          label: 'Shipping',
          task: 'Write the help page about shipping',
        },
      },
      {
        wait: 400,
        tool: {
          name: 'Read',
          kind: 'read',
          input: { file_path: `${help}/src/orders/status.ts` },
          takes: 300,
          agentId: 'orders',
        },
      },
      {
        wait: 200,
        tool: {
          name: 'Grep',
          kind: 'search',
          input: { pattern: 'refund', path: `${help}/src` },
          takes: 300,
          agentId: 'refunds',
        },
      },
      {
        wait: 200,
        tool: {
          name: 'WebFetch',
          kind: 'web_fetch',
          input: { url: 'https://carrier.example/delivery-times' },
          takes: 500,
          agentId: 'shipping',
          output: '# Delivery times\n\nStandard parcels arrive in 3 to 5 working days.',
        },
      },
      {
        wait: 300,
        tool: {
          name: 'Write',
          kind: 'write',
          input: {
            file_path: `${help}/docs/orders.md`,
            content: page(
              'Your orders',
              'Find every order under Account, with where it is right now.',
            ),
          },
          takes: 500,
          agentId: 'orders',
        },
      },
      { wait: 200, emit: { type: 'subagent.ended', agentId: 'orders', ok: true } },
      {
        wait: 300,
        tool: {
          name: 'Write',
          kind: 'write',
          input: {
            file_path: `${help}/docs/refunds.md`,
            content: page('Refunds', 'Ask within 30 days. The money is back in 5 working days.'),
          },
          takes: 500,
          agentId: 'refunds',
        },
      },
      { wait: 200, emit: { type: 'subagent.ended', agentId: 'refunds', ok: true } },
      {
        wait: 1500,
        tool: {
          name: 'Write',
          kind: 'write',
          input: {
            file_path: `${help}/docs/shipping.md`,
            content: page('Shipping', 'Standard parcels arrive in 3 to 5 working days.'),
          },
          takes: 900,
          agentId: 'shipping',
        },
      },
      { wait: 200, emit: { type: 'subagent.ended', agentId: 'shipping', ok: true } },
      {
        wait: 500,
        emit: {
          type: 'message',
          text: 'The three help pages are written. Shipping times come from the carrier’s own page.',
        },
      },
      { wait: 100, emit: { type: 'turn.ended', stop: 'completed' } },
    ],
  },
];
