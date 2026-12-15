import type { Stage, StageType } from '@aiview/protocol';
import { describe, expect, it } from 'vitest';
import { DemoConnector, Engine, readWorkflow, tablesIn } from '../src';

async function play(): Promise<Map<string, Stage[]>> {
  const engine = new Engine();
  engine.use(new DemoConnector({ speed: 2000, extra: true }));
  engine.subscribe(() => {
    for (const session of engine.list()) {
      for (const approval of engine.view(session.id)?.approvals ?? [])
        void engine.command({
          type: 'approve',
          sessionId: session.id,
          approvalId: approval.approvalId,
        });
    }
  });
  await engine.start();
  await new Promise((resolve) => setTimeout(resolve, 400));
  const stages = new Map<string, Stage[]>();
  for (const session of engine.list()) {
    expect(session.status, session.title).toBe('idle');
    stages.set(session.title, engine.view(session.id)!.stages);
  }
  await engine.stop();
  return stages;
}

const pick = <T extends StageType>(stages: Stage[] | undefined, type: T) =>
  stages?.find((stage): stage is Extract<Stage, { type: T }> => stage.type === type);

describe('stages', async () => {
  const all = await play();

  it('appear only where the work calls for them', () => {
    const types = (title: string) => all.get(title)?.map((stage) => stage.type);
    expect(types('bloom-shop')).toEqual(['plan', 'kitchen', 'data', 'security']);
    expect(types('pricing-research')).toEqual(['research']);
    expect(types('portfolio')).toEqual(['media', 'crew', 'security']);
    expect(types('studio-site')).toEqual(['kitchen', 'design', 'media']);
    expect(types('corner-bakery')).toEqual(['plan', 'data', 'automations', 'security']);
    expect(types('star-hopper')).toEqual(['media', 'game']);
    expect(types('help-center')).toEqual(['crew']);
  });

  it('map the app being built by what each part is for', () => {
    const kitchen = pick(all.get('bloom-shop'), 'kitchen')!;
    expect(kitchen.stations.map((station) => station.area)).toEqual(['pages', 'api', 'data']);
    expect(kitchen.stations[1]!.items[0]).toMatchObject({ label: '/api/newsletter', touch: 'new' });
    expect(kitchen).toMatchObject({ made: 2, changed: 2 });
  });

  it('follow the plan to its end', () => {
    const plan = pick(all.get('bloom-shop'), 'plan')!;
    expect(plan).toMatchObject({ done: 4, revisions: 5 });
    expect(plan.steps.every((step) => step.actions > 0)).toBe(true);
  });

  it('lay a research out as questions and sources', () => {
    const research = pick(all.get('pricing-research'), 'research')!;
    expect(research).toMatchObject({ read: 3, found: 4 });
    expect(research.sources.at(-1)!.pages[0]!.read).toBe(false);
  });

  it('read tables out of schemas and say what was done to the data', () => {
    expect(pick(all.get('bloom-shop'), 'data')!.tables[0]).toMatchObject({
      name: 'Subscriber',
      touch: 'new',
      columns: [{ name: 'id', key: true }, { name: 'email' }, { name: 'createdAt' }],
    });
    const bakery = pick(all.get('corner-bakery'), 'data')!;
    expect(bakery.tables.map((table) => table.name)).toEqual(['customers', 'orders']);
    expect(bakery.tables[1]!.columns[2]).toEqual({ name: 'total', kind: 'numeric(10, 2)' });
    expect(bakery.actions[0]).toMatchObject({ kind: 'read', table: 'orders' });
    expect(
      tablesIn('CREATE TABLE IF NOT EXISTS "users" (id serial PRIMARY KEY, name text);'),
    ).toEqual([
      {
        name: 'users',
        columns: [
          { name: 'id', kind: 'serial', key: true },
          { name: 'name', kind: 'text' },
        ],
      },
    ]);
  });

  it('say when an automation runs and what it does', () => {
    const flow = pick(all.get('corner-bakery'), 'automations')!.flows[0]!;
    expect(flow).toMatchObject({
      name: 'Weekly sales report',
      triggers: [{ kind: 'schedule', detail: '0 11 * * 1' }, { kind: 'manual' }],
      touch: 'new',
    });
    expect(flow.steps).toContain("Count last week's orders");
    expect(
      readWorkflow('on: [push, pull_request]\njobs:\n  a:\n    steps:\n      - run: make').triggers,
    ).toEqual([{ kind: 'push' }, { kind: 'pull_request' }]);
  });

  it('collect the colours and type a design is made of', () => {
    const design = pick(all.get('studio-site'), 'design')!;
    expect(design.colors[0]).toEqual({ value: '#fbf6ee', uses: 3 });
    expect(design.colors.map((color) => color.value)).toContain('#c8553d');
    expect(design.fonts).toEqual(['Fraunces', 'Inter']);
    expect(pick(all.get('studio-site'), 'media')!.items).toContainEqual(
      expect.objectContaining({ file: 'public/hero.webp', touch: 'new' }),
    );
  });

  it('see a game for its screens, its things and how it is played', () => {
    expect(pick(all.get('star-hopper'), 'game')).toMatchObject({
      engine: 'Phaser',
      scenes: ['MenuScene', 'PlayScene'],
      things: ['Fox', 'Star'],
      controls: ['keyboard', 'mouse'],
      assets: 2,
    });
  });

  it('keep a ledger of what reached beyond safe work', () => {
    const security = pick(all.get('portfolio'), 'security')!;
    expect(security.blocked).toBe(1);
    expect(security.events.some((event) => event.tier === 4 && event.blocked)).toBe(true);
    expect(pick(all.get('corner-bakery'), 'security')!.installs).toEqual(['nodemailer']);
  });

  it('put an agent and its helpers side by side', () => {
    const crew = pick(all.get('help-center'), 'crew')!;
    expect(crew.members.map((member) => member.label)).toEqual([
      undefined,
      'Orders',
      'Refunds',
      'Shipping',
    ]);
    expect(
      crew.members.slice(1).every((member) => member.status === 'done' && member.actions === 2),
    ).toBe(true);
  });
});
