import { describe, expect, it } from 'vitest';
import { plainText, readInline, readMarkdown } from '../src/markdown';

describe('readMarkdown', () => {
  it('reads the shapes agents write most', () => {
    const tree = readMarkdown(
      [
        '## Done',
        '',
        'I added **dark mode** and ran `pnpm test`.',
        '',
        '- Toggle in the header',
        '- Remembers the choice',
        '  - in `localStorage`',
        '',
        '1. Open the app',
        '2. Click the moon',
        '',
        '```ts',
        'const dark = true;',
        '```',
        '',
        '| File | Change |',
        '| --- | --- |',
        '| `theme.ts` | new |',
        '',
        '> One test still fails.',
        '',
        '---',
      ].join('\n'),
    );
    expect(tree.map((block) => block.type)).toEqual([
      'heading',
      'paragraph',
      'list',
      'list',
      'code',
      'table',
      'quote',
      'rule',
    ]);
    const [, , bullets, numbers, code, table] = tree;
    if (bullets?.type !== 'list' || numbers?.type !== 'list') throw new Error('lists');
    expect(bullets.ordered).toBe(false);
    expect(bullets.items).toHaveLength(2);
    expect(bullets.items[1]?.children[0]?.type).toBe('list');
    expect(numbers.ordered).toBe(true);
    expect(numbers.items.map((item) => plainText(item.content))).toEqual([
      'Open the app',
      'Click the moon',
    ]);
    expect(code).toEqual({ type: 'code', language: 'ts', text: 'const dark = true;' });
    if (table?.type !== 'table') throw new Error('table');
    expect(table.head.map(plainText)).toEqual(['File', 'Change']);
    expect(table.rows[0]?.map(plainText)).toEqual(['theme.ts', 'new']);
  });

  it('leaves plain text as paragraphs, keeping its line breaks', () => {
    expect(readMarkdown('Done.\nAll good.\n\nNext?')).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'Done.\nAll good.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Next?' }] },
    ]);
  });

  it('shows an answer that is still being written', () => {
    const tree = readMarkdown('Here:\n\n```js\nconst a = 1;');
    expect(tree[1]).toEqual({ type: 'code', language: 'js', text: 'const a = 1;' });
    expect(readInline('this is **not closed')).toEqual([
      { type: 'text', text: 'this is **not closed' },
    ]);
  });

  it('reads task lists', () => {
    const [list] = readMarkdown('- [x] Write it\n- [ ] Test it');
    if (list?.type !== 'list') throw new Error('list');
    expect(list.items.map((item) => item.checked)).toEqual([true, false]);
  });

  it('does not treat a sentence with a number as a list after a paragraph line', () => {
    const tree = readMarkdown('Steps:\n1. One\n2. Two');
    expect(tree.map((block) => block.type)).toEqual(['paragraph', 'list']);
  });
});

describe('readInline', () => {
  it('reads bold, italic, code, strike and links', () => {
    expect(readInline('**a** *b* _c_ `d` ~~e~~ [f](https://x.dev/y)')).toEqual([
      { type: 'strong', children: [{ type: 'text', text: 'a' }] },
      { type: 'text', text: ' ' },
      { type: 'em', children: [{ type: 'text', text: 'b' }] },
      { type: 'text', text: ' ' },
      { type: 'em', children: [{ type: 'text', text: 'c' }] },
      { type: 'text', text: ' ' },
      { type: 'code', text: 'd' },
      { type: 'text', text: ' ' },
      { type: 'strike', children: [{ type: 'text', text: 'e' }] },
      { type: 'text', text: ' ' },
      { type: 'link', url: 'https://x.dev/y', children: [{ type: 'text', text: 'f' }] },
    ]);
  });

  it('keeps names with underscores and stars in maths as they are', () => {
    expect(plainText(readInline('use snake_case_name and 2 * 3 * 4'))).toBe(
      'use snake_case_name and 2 * 3 * 4',
    );
    expect(readInline('use snake_case_name')).toHaveLength(1);
    expect(readInline('2 * 3 * 4')).toHaveLength(1);
  });

  it('only makes links out of web addresses', () => {
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'ms-settings:privacy']) {
      const nodes = readInline(`[click](${url})`);
      expect(nodes.some((node) => node.type === 'link')).toBe(false);
      expect(plainText(nodes)).toBe('click');
    }
    expect(readInline('see https://example.com/a.')).toEqual([
      { type: 'text', text: 'see ' },
      {
        type: 'link',
        url: 'https://example.com/a',
        children: [{ type: 'text', text: 'https://example.com/a' }],
      },
      { type: 'text', text: '.' },
    ]);
  });

  it('does not format inside code', () => {
    expect(readInline('`**x**`')).toEqual([{ type: 'code', text: '**x**' }]);
  });
});
