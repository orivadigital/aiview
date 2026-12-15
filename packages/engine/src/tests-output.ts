import type { Phrase, TestCase, TestsScene } from '@aiview/protocol';

// biome-ignore lint/suspicious/noControlCharactersInRegex: terminal colour codes are control characters
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
export const stripAnsi = (text: string) => text.replace(ANSI, '');

const MAX_CASES = 60;
const RUNNERS: ReadonlyArray<[RegExp, string]> = [
  [/\bvitest\b/, 'Vitest'],
  [/\bjest\b/, 'Jest'],
  [/\bplaywright\b/, 'Playwright'],
  [/\bpytest\b/, 'pytest'],
  [/\bcargo\s+test\b/, 'Cargo'],
  [/\bgo\s+test\b/, 'Go'],
  [/\bmocha\b/, 'Mocha'],
  [/\brspec\b/, 'RSpec'],
  [/\bphpunit\b/, 'PHPUnit'],
];

export function runnerOf(command: string): string | undefined {
  return RUNNERS.find(([pattern]) => pattern.test(command))?.[1];
}

const seconds = (value: string, unit: string) =>
  Math.round(Number(value) * (unit === 'ms' ? 1 : unit === 'm' || unit === 'min' ? 60000 : 1000));

const HTTP = new Set([
  200, 201, 204, 301, 302, 304, 400, 401, 403, 404, 405, 409, 422, 429, 500, 502, 503,
]);
const tidy = (value: string) => value.trim().replace(/[.,;]$/, '');

/**
 * Says why a test failed in plain words, when the runner's message has a
 * shape we recognize. Anything else is left as the runner wrote it.
 */
export function explainFailure(message: string): Phrase | undefined {
  const pair =
    /expected\s+(.+?)\s+to\s+(?:strictly\s+|deeply\s+)?(?:be|equal|eql|match)\s+(.+)$/i.exec(
      message,
    ) ?? /assert\s+(.+?)\s*==\s*(.+)$/i.exec(message);
  const reversed = /expected:?\s+(.+?),\s*(?:but\s+)?(?:got|received|was|actual):?\s+(.+)$/i.exec(
    message,
  );
  const got = pair?.[1] ?? reversed?.[2];
  const want = pair?.[2] ?? reversed?.[1];
  if (got !== undefined && want !== undefined) {
    const [g, w] = [tidy(got), tidy(want)];
    if (HTTP.has(Number(g)) && HTTP.has(Number(w)))
      return {
        key: 'fail.http',
        params: { got: g, want: w, gotMeans: `@http.${g}`, wantMeans: `@http.${w}` },
      };
    return { key: 'fail.expected', params: { got: g, want: w } };
  }
  if (/timed?\s?out|timeout/i.test(message)) return { key: 'fail.timeout' };
  if (/cannot find module|module ?not ?found|no such file|ENOENT|not found/i.test(message))
    return { key: 'fail.missing' };
  if (
    /TypeError|ReferenceError|NameError|AttributeError|is not defined|is not a function|cannot read propert|panicked|null pointer/i.test(
      message,
    )
  )
    return { key: 'fail.crash' };
  return undefined;
}

type Parsed = Pick<TestsScene, 'passed' | 'failed' | 'skipped' | 'durationMs' | 'cases'>;

/**
 * Reads the output of a test run, whatever printed it. Understands the shapes
 * Vitest, Jest, pytest, Cargo and Go print; anything else still gets its
 * totals when it ends with a "N passed, M failed" line.
 */
export function parseTests(raw: string): Parsed {
  const cases: TestCase[] = [];
  const byName = new Map<string, TestCase>();
  let file: string | undefined;
  /** A failure whose next meaningful line is its explanation. */
  let explain: TestCase | undefined;
  let totals: { passed: number; failed: number; skipped: number } | undefined;
  let durationMs: number | undefined;

  const add = (test: TestCase): TestCase => {
    const key = `${test.file ?? ''}\u0000${test.name}`;
    const known = byName.get(key);
    if (known) {
      known.status = test.status;
      return known;
    }
    byName.set(key, test);
    cases.push(test);
    return test;
  };
  const find = (name: string) => cases.findLast((test) => name.endsWith(test.name));
  const sum = (found: { passed: number; failed: number; skipped: number }) => {
    totals = totals
      ? {
          passed: totals.passed + found.passed,
          failed: totals.failed + found.failed,
          skipped: totals.skipped + found.skipped,
        }
      : found;
  };
  const counts = (text: string) => {
    const number = (word: RegExp) => Number(word.exec(text)?.[1] ?? 0);
    return {
      passed: number(/(\d+)\s+pass(?:ed|ing)?\b/i),
      failed: number(/(\d+)\s+(?:fail(?:ed|ing|ures?)?|errors?)\b/i),
      skipped: number(/(\d+)\s+(?:skipped|ignored|todo|pending)\b/i),
    };
  };

  const status = (word: string): TestCase['status'] =>
    /^(ok|PASS|PASSED)$/.test(word)
      ? 'pass'
      : /^(ignored|SKIP|SKIPPED|XFAIL)$/.test(word)
        ? 'skip'
        : 'fail';

  /** Checked in order; the first shape a line fits decides what it means. */
  const shapes: ReadonlyArray<[RegExp, (match: RegExpExecArray) => void]> = [
    // Vitest: one line per test file, with a count. Individual results may follow.
    [
      /^([✓✔√❯×✕])\s+(\S+\.[a-z]+)\s+\((\d+)\s+tests?(?:\s*\|\s*(\d+)\s+failed)?[^)]*\)/,
      (m) => {
        file = m[2];
        add({ name: m[2]!, status: Number(m[4] ?? 0) > 0 ? 'fail' : 'pass', count: Number(m[3]) });
      },
    ],
    [
      /^FAIL\s+(\S+\.[a-z]+)\s+>\s+(.+)$/,
      (m) => {
        const name = m[2]!.split(' > ').at(-1)!;
        explain = find(name) ?? add({ name, file: m[1], status: 'fail' });
        explain.status = 'fail';
      },
    ],
    [
      /^(PASS|FAIL)\s+(\S+\.[a-z]+)\s*(?:\([\d.]+\s*m?s\))?$/,
      (m) => {
        file = m[2];
      },
    ],
    [
      /^●\s+(.+)$/,
      (m) => {
        explain = find(m[1]!.split(' › ').at(-1)!);
      },
    ],
    [
      /^[✓✔√]\s+(.+?)(?:\s+\(?[\d.]+\s*m?s\)?)?$/,
      (m) => void add({ name: m[1]!, file, status: 'pass' }),
    ],
    [
      /^[×✕✗✘]\s+(.+?)(?:\s+\(?[\d.]+\s*m?s\)?)?$/,
      (m) => {
        explain = add({ name: m[1]!, file, status: 'fail' });
      },
    ],
    [/^[↓○]\s+(.+?)(?:\s+\[skipped\])?$/, (m) => void add({ name: m[1]!, file, status: 'skip' })],
    // pytest
    [
      /^(\S+?)::(\S+)\s+(PASSED|FAILED|ERROR|SKIPPED|XFAIL)\b/,
      (m) => void add({ name: m[2]!, file: m[1], status: status(m[3]!) }),
    ],
    [
      /^(?:FAILED|ERROR)\s+(\S+?)::(\S+)(?:\s+-\s+(.+))?$/,
      (m) => {
        const test = add({ name: m[2]!, file: m[1], status: 'fail' });
        if (m[3]) test.message = m[3].slice(0, 240);
      },
    ],
    [
      /^=+\s*(.*?\b(?:passed|failed|error)\b.*?)\s+in\s+([\d.]+)\s*s/,
      (m) => {
        sum(counts(m[1]!));
        durationMs = seconds(m[2]!, 's');
      },
    ],
    // Cargo
    [
      /^test\s+(\S+)\s+\.\.\.\s+(ok|FAILED|ignored)/,
      (m) => {
        const path = m[1]!.split('::');
        add({
          name: path.at(-1)!,
          file: path.slice(0, -1).join('::') || undefined,
          status: status(m[2]!),
        });
      },
    ],
    [
      /^test result:.*?(\d+ passed.*?)(?:finished in ([\d.]+)s)?$/,
      (m) => {
        sum(counts(m[1]!));
        if (m[2]) durationMs = (durationMs ?? 0) + seconds(m[2], 's');
      },
    ],
    // Go
    [
      /^--- (PASS|FAIL|SKIP):\s+(\S+)/,
      (m) => {
        const test = add({ name: m[2]!, status: status(m[1]!) });
        if (test.status === 'fail') explain = test;
      },
    ],
    // Vitest and Jest totals.
    [
      /^Tests:?\s+(.*\d+\s+(?:passed|failed).*)$/,
      (m) => {
        totals = counts(m[1]!);
      },
    ],
    [
      /^(?:Duration|Time:?)\s+([\d.]+)\s*(ms|s|m|min)\b/,
      (m) => {
        durationMs = seconds(m[1]!, m[2]!);
      },
    ],
  ];

  for (const rawLine of stripAnsi(raw).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '') continue;

    // An explanation right under a failure.
    const waiting = explain as TestCase | undefined;
    if (waiting && !waiting.message) {
      const arrow = /^→\s*(.+)$/.exec(line);
      const reason =
        arrow?.[1] ??
        (/error|expect|assert|panicked|received|!=|≠/i.test(line) && !/^[✓✔√×✕✗✘●]/.test(line)
          ? line
          : undefined);
      if (reason) {
        waiting.message = reason.slice(0, 240);
        explain = undefined;
        continue;
      }
    }

    for (const [shape, read] of shapes) {
      const match = shape.exec(line);
      if (match) {
        read(match);
        break;
      }
    }
  }

  // A file row is only useful when its tests were not listed one by one.
  const listed = new Set(cases.filter((test) => test.count === undefined).map((test) => test.file));
  const kept = cases.filter((test) => test.count === undefined || !listed.has(test.name));
  const weight = (status: TestCase['status']) =>
    kept.filter((test) => test.status === status).reduce((n, test) => n + (test.count ?? 1), 0);
  const counted = totals ?? {
    passed: weight('pass'),
    failed: weight('fail'),
    skipped: weight('skip'),
  };

  for (const test of kept) if (test.message) test.reason = explainFailure(test.message);
  return { ...counted, durationMs, cases: kept.slice(0, MAX_CASES) };
}
