import { appendFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Found, watch } from '../src/host/watch';

const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 20));
};

describe('following agents from the editor', () => {
  it('hands over new lines of a Codex session, then only what is added', async () => {
    const home = await mkdtemp(join(tmpdir(), 'aiview-vscode-'));
    const day = join(home, '.codex', 'sessions', '2026', '12', '15');
    await mkdir(day, { recursive: true });
    const file = join(day, 'rollout-2026-12-15T01-02-03-abc.jsonl');
    await writeFile(file, '{"a":1}\n{"b":');
    const found: Found[] = [];
    const stop = watch('codex', (item) => found.push(item), { home, pollMs: 20 });
    await until(() => found.length === 1);
    expect(found[0]).toMatchObject({ type: 'lines', lines: ['{"a":1}'], start: true });
    await appendFile(file, '2}\n');
    await until(() => found.length === 2);
    expect(found[1]).toMatchObject({ lines: ['{"b":2}'], start: false });
    stop();
  });

  it('hands over a Gemini session whole each time it is rewritten', async () => {
    const home = await mkdtemp(join(tmpdir(), 'aiview-vscode-'));
    const chats = join(home, '.gemini', 'tmp', 'ab12', 'chats');
    await mkdir(chats, { recursive: true });
    const file = join(chats, 'session-1.json');
    await writeFile(file, '{"messages":[]}');
    const found: Found[] = [];
    const stop = watch('gemini', (item) => found.push(item), { home, pollMs: 20 });
    await until(() => found.length === 1);
    await writeFile(file, '{"messages":[{"id":"a"}]}');
    await until(() => found.length === 2);
    expect(found[1]).toMatchObject({ type: 'files', text: '{"messages":[{"id":"a"}]}' });
    stop();
  });
});
