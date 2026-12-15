import type { BrowserScene, Narration } from '@aiview/protocol';
import { describe, expect, it } from 'vitest';
import {
  demoNarrator,
  explainFailure,
  formatPhrase,
  type NarrationRequest,
  pageBlocks,
  parseTests,
} from '../src';
import { run, tool } from './helpers';

describe('why a test failed', () => {
  it('turns "expected X to be Y" around into what should have happened', () => {
    expect(explainFailure('AssertionError: expected 3 to be 4')).toEqual({
      key: 'fail.expected',
      params: { got: '3', want: '4' },
    });
    expect(explainFailure('assert total == 10')).toEqual({
      key: 'fail.expected',
      params: { got: 'total', want: '10' },
    });
    expect(explainFailure('math_test.go:9: expected 1, got 2')).toEqual({
      key: 'fail.expected',
      params: { got: '2', want: '1' },
    });
  });

  it('says what web response codes mean, in the language asked for', () => {
    const reason = explainFailure('expected 200 to be 400')!;
    expect(reason.key).toBe('fail.http');
    expect(formatPhrase(reason, 'pt-BR')).toBe(
      'O app deveria ter respondido 400 (pedido recusado por estar errado), mas respondeu 200 (deu certo).',
    );
    expect(formatPhrase(reason, 'en')).toContain('400 (request refused as wrong)');
  });

  it('recognizes timeouts, missing things and crashes, and leaves the rest alone', () => {
    expect(explainFailure('Test timed out in 5000ms')?.key).toBe('fail.timeout');
    expect(explainFailure("Cannot find module './db'")?.key).toBe('fail.missing');
    expect(explainFailure('TypeError: x is not a function')?.key).toBe('fail.crash');
    expect(explainFailure('something odd happened')).toBeUndefined();
  });

  it('attaches the reason to the failed test', () => {
    const result = parseTests(' × rejects bad input\n   → expected 200 to be 400\n');
    expect(result.cases[0]!.reason?.key).toBe('fail.http');
  });
});

describe('reading a page', () => {
  it('lays markdown out as headings, text, lists, quotes and tables', () => {
    const { blocks, more } = pageBlocks(
      '# Title\n\nA **bold** [link](https://x.example).\nSame paragraph.\n\n- one\n- two\n\n> said\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```\ncode here\n```\n',
    );
    expect(more).toBe(0);
    expect(blocks).toEqual([
      { type: 'heading', text: 'Title' },
      { type: 'text', text: 'A bold link. Same paragraph.' },
      { type: 'list', items: ['one', 'two'] },
      { type: 'quote', text: 'said' },
      {
        type: 'table',
        rows: [
          ['A', 'B'],
          ['1', '2'],
        ],
      },
      { type: 'code', text: 'code here' },
    ]);
  });

  it('reads HTML too, without scripts or styles', () => {
    const { blocks } = pageBlocks(
      '<html><head><style>p{}</style></head><body><h1>Hi</h1><p>One &amp; two</p><ul><li>a</li><li>b</li></ul><script>x()</script></body></html>',
    );
    expect(blocks).toEqual([
      { type: 'heading', text: 'Hi' },
      { type: 'text', text: 'One & two' },
      { type: 'list', items: ['a', 'b'] },
    ]);
  });

  it('stops at a readable length and says how much is left', () => {
    const { blocks, more } = pageBlocks(
      Array.from({ length: 400 }, (_, i) => `Paragraph number ${i} with some words in it.`).join(
        '\n\n',
      ),
    );
    expect(blocks.length).toBeLessThanOrEqual(60);
    expect(more).toBeGreaterThan(1000);
  });

  it('titles a page by its heading without repeating it', () => {
    const { view } = run(
      tool(
        'WebFetch',
        'web_fetch',
        { url: 'https://one.example/p' },
        { output: '# Plans\n\nIntro.\n\n## Details\n\n- a' },
      ),
    );
    const scene = view.beats.at(-1)!.scene as BrowserScene;
    expect(scene.title).toBe('Plans');
    expect(scene.blocks.map((block) => block.type)).toEqual(['text', 'heading', 'list']);
  });

  it('marks the search result the agent went on to open', () => {
    const { view } = run([
      ...tool(
        'search',
        'web_search',
        { query: 'q' },
        { output: '[One](https://one.example/a)\n[Two](https://two.example/b/)' },
      ),
      ...tool('fetch', 'web_fetch', { url: 'https://two.example/b' }, { output: 'hello' }),
    ]);
    const search = view.beats.find(
      (beat) => beat.scene?.type === 'browser' && beat.scene.mode === 'search',
    )!.scene as BrowserScene;
    expect(search.results.map((result) => result.opened ?? false)).toEqual([false, true]);
  });
});

describe('narration', () => {
  const counting = () => {
    const asked: NarrationRequest[] = [];
    return {
      asked,
      narrator: {
        id: 'test',
        explain: async (request: NarrationRequest): Promise<Narration> => {
          asked.push(request);
          return { summary: `${request.kind} in ${request.locale}`, notes: [] };
        },
      },
    };
  };

  it('is absent without a narrator', async () => {
    const { engine, view, id } = run(tool('Write', 'write', { file_path: 'a.ts', content: 'x' }));
    expect(engine.narrates).toBe(false);
    expect(await engine.narrate(id, view.beats.at(-1)!.id, 'en')).toBeUndefined();
  });

  it('explains code, test runs and thoughts, once per language', async () => {
    const { engine, view, id } = run([
      { type: 'reasoning', text: 'Let me think.' },
      ...tool('Write', 'write', { file_path: 'a.ts', content: 'x' }),
      ...tool('Bash', 'execute', { command: 'pnpm test' }, { output: ' ✓ one\n' }),
      ...tool('Bash', 'execute', { command: 'ls' }, { output: 'a.ts' }),
    ]);
    const { asked, narrator } = counting();
    engine.narrateWith(narrator);
    const [thought, code, tests, terminal] = view.beats.map((beat) => beat.id) as [
      string,
      string,
      string,
      string,
    ];

    expect((await engine.narrate(id, thought, 'en'))?.summary).toBe('thought in en');
    expect((await engine.narrate(id, code, 'pt-BR'))?.summary).toBe('code in pt-BR');
    expect((await engine.narrate(id, tests, 'en'))?.summary).toBe('tests in en');
    expect(await engine.narrate(id, terminal, 'en')).toBeUndefined();

    await engine.narrate(id, code, 'pt-BR');
    expect(asked).toHaveLength(3);
    await engine.narrate(id, code, 'en');
    expect(asked).toHaveLength(4);
  });

  it('does not explain an action that is still running', async () => {
    const { engine, view, id } = run([
      {
        type: 'tool.started',
        callId: 'w',
        name: 'Write',
        kind: 'write',
        input: { file_path: 'a.ts', content: 'x' },
      },
    ]);
    engine.narrateWith(counting().narrator);
    expect(await engine.narrate(id, view.beats.at(-1)!.id, 'en')).toBeUndefined();
  });

  it('leaves what the narrator does not want until a person asks', async () => {
    const { engine, view, id } = run([
      ...tool('Write', 'write', { file_path: 'a.ts', content: 'x' }),
    ]);
    const { asked, narrator } = counting();
    engine.narrateWith({ ...narrator, wants: () => false });
    const code = view.beats.at(-1)!.id;
    expect(await engine.narrate(id, code, 'en')).toBeUndefined();
    expect(asked).toHaveLength(0);
    expect((await engine.narrate(id, code, 'en', { asked: true }))?.summary).toBe('code in en');
    // Once paid for, it is shown without asking again.
    expect((await engine.narrate(id, code, 'en'))?.summary).toBe('code in en');
    // The fuller explanation is its own request.
    await engine.narrate(id, code, 'en', { asked: true, depth: 'deep' });
    expect(asked.map((request) => request.depth)).toEqual([undefined, 'deep']);
  });

  it('never hands a file of secrets to the narrator', async () => {
    const { engine, view, id } = run(
      tool('Write', 'write', { file_path: '.env', content: 'KEY=1' }),
    );
    const { asked, narrator } = counting();
    engine.narrateWith(narrator);
    expect(await engine.narrate(id, view.beats.at(-1)!.id, 'en')).toBeUndefined();
    expect(asked).toHaveLength(0);
  });

  it('tries again after a narrator fails', async () => {
    const { engine, view, id } = run(tool('Write', 'write', { file_path: 'a.ts', content: 'x' }));
    let calls = 0;
    engine.narrateWith({
      id: 'flaky',
      explain: async () => {
        if (++calls === 1) throw new Error('offline');
        return { summary: 'ok', notes: [] };
      },
    });
    const beat = view.beats.at(-1)!.id;
    expect(await engine.narrate(id, beat, 'en')).toBeUndefined();
    expect((await engine.narrate(id, beat, 'en'))?.summary).toBe('ok');
  });

  it('the demo narrator explains the demo in both languages', async () => {
    const narrator = demoNarrator(0);
    const code = await narrator.explain({
      kind: 'code',
      locale: 'pt-BR',
      file: 'app/api/newsletter/route.ts',
      language: 'typescript',
      action: 'created',
      lines: [],
    });
    expect(code?.summary).toContain('newsletter');
    expect(code?.notes[0]?.lines).toEqual([4, 5]);
    const tests = await narrator.explain({
      kind: 'tests',
      locale: 'en',
      cases: [{ name: 'rejects an invalid email address', status: 'fail' }],
    });
    expect(tests?.notes[0]?.why).toContain('not-an-email');
  });
});
