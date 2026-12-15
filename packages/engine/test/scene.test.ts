import type {
  BrowserScene,
  CodeScene,
  FindScene,
  PlanScene,
  TerminalScene,
  TestsScene,
} from '@aiview/protocol';
import { describe, expect, it } from 'vitest';
import { formatPhrase, LOCALES, outlineOf, parseTests, roleOf } from '../src';
import { type Emit, run, tool } from './helpers';

const scene = <T>(events: Emit[]) => run(events).view.beats.at(-1)!.scene as T;

describe('what a file is for', () => {
  it('reads the address and the methods of an API route', () => {
    const role = roleOf(
      'app/(shop)/api/newsletter/route.ts',
      'export async function POST(request) {}',
    );
    expect(role).toEqual({
      key: 'role.api_route.methods',
      params: { route: '/api/newsletter', methods: 'POST' },
    });
  });

  it('knows pages, tests, styles, database and settings by convention', () => {
    expect(roleOf('app/pricing/page.tsx')).toEqual({
      key: 'role.page',
      params: { route: '/pricing' },
    });
    expect(roleOf('app/page.tsx')).toEqual({ key: 'role.page', params: { route: '/' } });
    expect(roleOf('src/cart.test.ts').key).toBe('role.test');
    expect(roleOf('src/app.css').key).toBe('role.styles');
    expect(roleOf('prisma/schema.prisma').key).toBe('role.schema');
    expect(roleOf('.env.local').key).toBe('role.env');
    expect(roleOf('vite.config.ts').key).toBe('role.config');
    expect(roleOf('package.json').key).toBe('role.manifest');
    expect(roleOf('components/Button.tsx')).toEqual({
      key: 'role.component',
      params: { name: 'Button' },
    });
    expect(roleOf('src/engine.rs')).toEqual({ key: 'role.code', params: { language: 'Rust' } });
    expect(roleOf('LICENSE').key).toBe('role.file');
  });

  it('has a sentence for every role in every language', () => {
    const files = [
      'app/api/x/route.ts',
      'app/page.tsx',
      'a.test.ts',
      'a.css',
      'schema.prisma',
      '.env',
      'x.rs',
      'LICENSE',
      'lib/a.ts',
      'README.md',
    ];
    for (const locale of LOCALES)
      for (const file of files) {
        const sentence = formatPhrase(roleOf(file), locale);
        expect(sentence).not.toContain('role.');
        // Chinese says in a few characters what takes other languages a line.
        expect(sentence.length).toBeGreaterThan(locale === 'zh-CN' ? 6 : 12);
      }
  });

  it('lists what a file defines', () => {
    expect(outlineOf('export function a() {}\nconst x = 1\nclass B {}\nmodel User {\n')).toEqual([
      'a',
      'B',
      'User',
    ]);
  });
});

describe('code scenes', () => {
  it('shows a new file with its lines and what it is for', () => {
    const code = scene<CodeScene>(
      tool('Write', 'write', {
        file_path: '/work/app/app/api/hello/route.ts',
        content: 'export function GET() {\n  return 1;\n}\n',
      }),
    );
    expect(code).toMatchObject({
      type: 'code',
      action: 'created',
      file: 'app/api/hello/route.ts',
      language: 'typescript',
      added: 3,
      outline: ['GET'],
    });
    expect(code.role.key).toBe('role.api_route.methods');
    expect(code.lines).toEqual([
      { n: 1, text: 'export function GET() {' },
      { n: 2, text: '  return 1;' },
      { n: 3, text: '}' },
    ]);
  });

  it('shows only what an edit changed, with a little around it', () => {
    const code = scene<CodeScene>(
      tool('Edit', 'edit', {
        file_path: '/work/app/a.ts',
        old_string: 'a\nb\nc\nd',
        new_string: 'a\nb\nX\nY\nd',
      }),
    );
    expect(code).toMatchObject({ action: 'changed', added: 2, removed: 1 });
    expect(code.lines).toEqual([
      { text: 'a' },
      { text: 'b' },
      { text: 'c', mark: 'del' },
      { text: 'X', mark: 'add' },
      { text: 'Y', mark: 'add' },
      { text: 'd' },
    ]);
  });

  it('reads a patch', () => {
    const code = scene<CodeScene>(
      tool('apply_patch', 'edit', { path: 'a.py', patch: '@@\n keep\n-old\n+new\n' }),
    );
    expect(code.lines).toEqual([
      { text: 'keep' },
      { text: 'old', mark: 'del' },
      { text: 'new', mark: 'add' },
    ]);
  });

  it('fills a read with the file once it arrives, keeping line numbers', () => {
    const code = scene<CodeScene>(
      tool(
        'Read',
        'read',
        { file_path: '/work/app/a.ts' },
        { output: '     7→const a = 1;\n     8→export function go() {}' },
      ),
    );
    expect(code.lines[0]).toEqual({ n: 7, text: 'const a = 1;' });
    expect(code.outline).toEqual(['go']);
  });

  it('keeps long files short and says how much is left', () => {
    const content = Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n');
    const code = scene<CodeScene>(tool('Write', 'write', { file_path: 'big.txt', content }));
    expect(code.lines).toHaveLength(60);
    expect(code.more).toBe(140);
  });

  it('drops the scene when several reads share a beat', () => {
    const { view } = run([
      ...tool('Read', 'read', { file_path: 'a.ts' }),
      ...tool('Read', 'read', { file_path: 'b.ts' }),
    ]);
    expect(view.beats.at(-1)!.count).toBe(2);
    expect(view.beats.at(-1)!.scene).toBeUndefined();
  });
});

describe('test runs', () => {
  it('reads Vitest', () => {
    const result = parseTests(
      ' ✓ src/a.test.ts (2 tests) 4ms\n ❯ src/b.test.ts (2 tests | 1 failed) 8ms\n   ✓ adds 1ms\n   × subtracts 2ms\n     → expected 1 to be 2\n\n Test Files  1 failed | 1 passed (2)\n      Tests  1 failed | 3 passed (4)\n   Duration  312ms\n',
    );
    expect(result).toMatchObject({ passed: 3, failed: 1, skipped: 0, durationMs: 312 });
    expect(result.cases).toEqual([
      { name: 'src/a.test.ts', status: 'pass', count: 2 },
      { name: 'adds', file: 'src/b.test.ts', status: 'pass' },
      {
        name: 'subtracts',
        file: 'src/b.test.ts',
        status: 'fail',
        message: 'expected 1 to be 2',
        reason: { key: 'fail.expected', params: { got: '1', want: '2' } },
      },
    ]);
  });

  it('reads Jest', () => {
    const result = parseTests(
      'FAIL src/cart.test.js\n  ✓ adds an item (2 ms)\n  ✕ removes an item (1 ms)\n\n  ● cart › removes an item\n\n    expect(received).toBe(expected)\n\nTests:       1 failed, 1 passed, 2 total\nTime:        1.2 s\n',
    );
    expect(result).toMatchObject({ passed: 1, failed: 1, durationMs: 1200 });
    expect(result.cases[1]).toEqual({
      name: 'removes an item',
      file: 'src/cart.test.js',
      status: 'fail',
      message: 'expect(received).toBe(expected)',
    });
  });

  it('reads pytest', () => {
    const result = parseTests(
      'tests/test_api.py::test_ok PASSED\ntests/test_api.py::test_bad FAILED\nFAILED tests/test_api.py::test_bad - assert 200 == 400\n==== 1 failed, 1 passed in 0.12s ====\n',
    );
    expect(result).toMatchObject({ passed: 1, failed: 1, durationMs: 120 });
    expect(result.cases[1]!.message).toBe('assert 200 == 400');
  });

  it('reads Cargo and Go', () => {
    const cargo = parseTests(
      'test tail::tests::reads ... ok\ntest tail::tests::skips ... FAILED\n\ntest result: FAILED. 1 passed; 1 failed; 0 ignored; finished in 0.02s\n',
    );
    expect(cargo).toMatchObject({ passed: 1, failed: 1 });
    expect(cargo.cases[0]).toEqual({ name: 'reads', file: 'tail::tests', status: 'pass' });
    const go = parseTests(
      '--- PASS: TestAdd (0.00s)\n--- FAIL: TestSub (0.00s)\n    math_test.go:9: expected 1, got 2\n',
    );
    expect(go).toMatchObject({ passed: 1, failed: 1 });
    expect(go.cases[1]!.message).toContain('expected 1');
  });

  it('counts by itself when the output has no totals, and ignores colour codes', () => {
    const result = parseTests(' \u001b[32m✓\u001b[39m one\n \u001b[31m×\u001b[39m two\n');
    expect(result).toMatchObject({ passed: 1, failed: 1 });
  });

  it('fills in while the run is going, then settles', () => {
    const start: Emit = {
      type: 'tool.started',
      callId: 't1',
      name: 'Bash',
      kind: 'execute',
      input: { command: 'pnpm test' },
    };
    const first = scene<TestsScene>([start]);
    expect(first).toMatchObject({ type: 'tests', state: 'running', cases: [] });

    const midway = scene<TestsScene>([
      start,
      { type: 'tool.progress', callId: 't1', output: ' ✓ one\n' },
      { type: 'tool.progress', callId: 't1', output: ' × two\n' },
    ]);
    expect(midway).toMatchObject({ state: 'running', passed: 1, failed: 1 });

    const done = scene<TestsScene>([
      start,
      { type: 'tool.progress', callId: 't1', output: ' ✓ one\n ✓ two\n' },
      { type: 'tool.finished', callId: 't1', ok: true },
    ]);
    expect(done).toMatchObject({ state: 'passed', passed: 2, failed: 0 });
  });

  it('calls a run failed when the command failed even with nothing to parse', () => {
    const tests = scene<TestsScene>(
      tool(
        'Bash',
        'execute',
        { command: 'npm test' },
        { ok: false, output: 'sh: vitest: not found' },
      ),
    );
    expect(tests).toMatchObject({ state: 'failed', passed: 0, failed: 0 });
  });
});

describe('other scenes', () => {
  it('lists what a web search found', () => {
    const output =
      'Links: [{"title":"Pricing","url":"https://www.one.example/pricing"},{"title":"Docs","url":"https://two.example/docs"}]';
    const browser = scene<BrowserScene>(
      tool('WebSearch', 'web_search', { query: 'pricing' }, { output }),
    );
    expect(browser).toMatchObject({ mode: 'search', query: 'pricing', state: 'done' });
    expect(browser.results).toEqual([
      {
        title: 'Pricing',
        url: 'https://www.one.example/pricing',
        site: 'one.example',
        snippet: undefined,
      },
      { title: 'Docs', url: 'https://two.example/docs', site: 'two.example', snippet: undefined },
    ]);
  });

  it('finds results written as links too', () => {
    const browser = scene<BrowserScene>(
      tool(
        'search',
        'web_search',
        { query: 'x' },
        { output: '1. [First](https://a.example/1)\n2. [Second](https://b.example/2)' },
      ),
    );
    expect(browser.results.map((result) => result.title)).toEqual(['First', 'Second']);
  });

  it('shows the title and the start of a page', () => {
    const browser = scene<BrowserScene>(
      tool(
        'WebFetch',
        'web_fetch',
        { url: 'https://www.one.example/pricing' },
        { output: '# Plans\n\nThe **Growth** plan costs $10.' },
      ),
    );
    expect(browser).toMatchObject({
      mode: 'page',
      site: 'one.example',
      title: 'Plans',
      state: 'done',
    });
    expect(browser.excerpt).toBe('The Growth plan costs $10.');
  });

  it('marks a page that would not open', () => {
    const browser = scene<BrowserScene>(
      tool('WebFetch', 'web_fetch', { url: 'https://one.example' }, { ok: false, output: '404' }),
    );
    expect(browser.state).toBe('failed');
  });

  it('keeps the end of what a command printed', () => {
    const output = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n');
    const terminal = scene<TerminalScene>(
      tool('Bash', 'execute', { command: 'make all' }, { output }),
    );
    expect(terminal).toMatchObject({
      type: 'terminal',
      command: 'make all',
      state: 'ok',
      more: 14,
    });
    expect(terminal.output.at(-1)).toBe('line 29');
  });

  it('turns a to-do list into steps', () => {
    const plan = scene<PlanScene>(
      tool('TodoWrite', 'plan', {
        todos: [
          { content: 'One', status: 'completed' },
          { content: 'Two', status: 'in_progress' },
          'Three',
        ],
      }),
    );
    expect(plan.steps).toEqual([
      { text: 'One', status: 'done' },
      { text: 'Two', status: 'doing' },
      { text: 'Three', status: 'todo' },
    ]);
  });

  it('lists where a search landed', () => {
    const find = scene<FindScene>(
      tool(
        'Grep',
        'search',
        { pattern: 'email' },
        { output: 'Found 2 files\nsrc/a.ts:12:  const email = 1;\nsrc/b.ts' },
      ),
    );
    expect(find).toMatchObject({ query: 'email', state: 'done', more: 0 });
    expect(find.matches).toEqual([
      { file: 'src/a.ts', line: 12, text: 'const email = 1;' },
      { file: 'src/b.ts' },
    ]);
  });

  it('stops every scene moving when the turn ends', () => {
    const { view } = run([
      {
        type: 'tool.started',
        callId: 'x1',
        name: 'Bash',
        kind: 'execute',
        input: { command: 'sleep 9' },
      },
      { type: 'turn.ended', stop: 'interrupted' },
    ]);
    expect((view.beats.at(-1)!.scene as TerminalScene).state).toBe('ok');
  });
});
