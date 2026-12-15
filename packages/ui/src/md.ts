/**
 * A small Markdown reader for what agents write to the person.
 *
 * Agents answer in Markdown: headings, lists, bold, code, tables. This turns
 * that text into a tree the interface draws with its own elements. It never
 * produces HTML, so nothing an agent writes can run in the window, and it is
 * forgiving: text that is still being written, or is not Markdown at all,
 * comes out as plain paragraphs.
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'strike'; children: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; url: string; children: Inline[] };

export interface ListItem {
  /** Set on task list items: `- [ ]` and `- [x]`. */
  checked?: boolean;
  content: Inline[];
  children: Block[];
}

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; content: Inline[] }
  | { type: 'paragraph'; content: Inline[] }
  | { type: 'code'; language: string; text: string }
  | { type: 'quote'; children: Block[] }
  | { type: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { type: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { type: 'rule' };

const FENCE = /^ {0,3}(```+|~~~+)\s*([\w+#.-]*)/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const ITEM = /^(\s*)(?:([-*+])|(\d{1,9})[.)])\s+(.*)$/;
const QUOTE = /^ {0,3}>\s?(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

/** Reads Markdown text into blocks. */
export function readMarkdown(text: string): Block[] {
  return blocks(text.replace(/\r\n?/g, '\n').split('\n'));
}

function blocks(lines: string[]): Block[] {
  const out: Block[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at] ?? '';
    if (!line.trim()) {
      at += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const mark = fence[1] ?? '```';
      const body: string[] = [];
      at += 1;
      // An unclosed fence is an answer still being written: take what there is.
      while (at < lines.length && !(lines[at] ?? '').trim().startsWith(mark)) {
        body.push(lines[at] ?? '');
        at += 1;
      }
      at += 1;
      out.push({ type: 'code', language: (fence[2] ?? '').toLowerCase(), text: body.join('\n') });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = Math.min((heading[1] ?? '#').length, 3) as 1 | 2 | 3;
      out.push({ type: 'heading', level, content: readInline(heading[2] ?? '') });
      at += 1;
      continue;
    }

    if (RULE.test(line)) {
      out.push({ type: 'rule' });
      at += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const inner: string[] = [];
      while (at < lines.length && QUOTE.test(lines[at] ?? '')) {
        inner.push(QUOTE.exec(lines[at] ?? '')?.[1] ?? '');
        at += 1;
      }
      out.push({ type: 'quote', children: blocks(inner) });
      continue;
    }

    if (
      line.includes('|') &&
      TABLE_RULE.test(lines[at + 1] ?? '') &&
      (lines[at + 1] ?? '').includes('-')
    ) {
      const head = cells(line);
      const rows: Inline[][][] = [];
      at += 2;
      while (at < lines.length && (lines[at] ?? '').includes('|') && (lines[at] ?? '').trim()) {
        const row = cells(lines[at] ?? '');
        // Every row is as wide as the header, so the table stays a grid.
        rows.push(head.map((_, column) => row[column] ?? []));
        at += 1;
      }
      out.push({ type: 'table', head, rows });
      continue;
    }

    if (ITEM.test(line)) {
      const [list, next] = readList(lines, at);
      out.push(list);
      at = next;
      continue;
    }

    const para: string[] = [];
    while (at < lines.length) {
      const here = lines[at] ?? '';
      if (!here.trim() || FENCE.test(here) || HEADING.test(here) || RULE.test(here)) break;
      if (QUOTE.test(here) || (para.length > 0 && ITEM.test(here))) break;
      para.push(here.trim());
      at += 1;
    }
    out.push({ type: 'paragraph', content: readInline(para.join('\n')) });
  }
  return out;
}

const indentOf = (line: string) => (/^\s*/.exec(line)?.[0] ?? '').replace(/\t/g, '    ').length;

function readList(lines: string[], from: number): [Block, number] {
  const first = ITEM.exec(lines[from] ?? '');
  const base = indentOf(lines[from] ?? '');
  const ordered = first?.[3] !== undefined;
  const items: ListItem[] = [];
  let at = from;

  while (at < lines.length) {
    const line = lines[at] ?? '';
    const match = ITEM.exec(line);
    if (!match || indentOf(line) > base + 1 || indentOf(line) < base) break;
    if ((match[3] !== undefined) !== ordered) break;

    let text = match[4] ?? '';
    let checked: boolean | undefined;
    const task = /^\[([ xX])\]\s+(.*)$/.exec(text);
    if (task) {
      checked = task[1] !== ' ';
      text = task[2] ?? '';
    }
    at += 1;

    // What belongs to this item: indented lines, and blank lines between them.
    const inner: string[] = [];
    while (at < lines.length) {
      const here = lines[at] ?? '';
      if (!here.trim()) {
        const after = lines[at + 1] ?? '';
        if (after.trim() && indentOf(after) > base + 1) {
          inner.push('');
          at += 1;
          continue;
        }
        break;
      }
      if (indentOf(here) <= base + 1) {
        // A line right under the item with no marker continues its sentence.
        if (!ITEM.test(here) && inner.length === 0 && !FENCE.test(here) && !HEADING.test(here)) {
          text += `\n${here.trim()}`;
          at += 1;
          continue;
        }
        break;
      }
      inner.push(here);
      at += 1;
    }
    const cut = Math.min(...inner.filter((l) => l.trim()).map(indentOf), Number.POSITIVE_INFINITY);
    const children = inner.length
      ? blocks(inner.map((l) => l.replace(/\t/g, '    ').slice(Number.isFinite(cut) ? cut : 0)))
      : [];
    items.push({
      ...(checked === undefined ? {} : { checked }),
      content: readInline(text),
      children,
    });

    // One blank line between items keeps the list going.
    if (
      !(lines[at] ?? '').trim() &&
      ITEM.test(lines[at + 1] ?? '') &&
      indentOf(lines[at + 1] ?? '') === base
    ) {
      at += 1;
    }
  }
  return [{ type: 'list', ordered, start: Number(first?.[3] ?? 1), items }, at];
}

function cells(line: string): Inline[][] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const out: string[] = [];
  let cell = '';
  let inCode = false;
  for (let at = 0; at < trimmed.length; at += 1) {
    const ch = trimmed[at];
    if (ch === '\\' && trimmed[at + 1] === '|') {
      cell += '|';
      at += 1;
    } else if (ch === '`') {
      inCode = !inCode;
      cell += ch;
    } else if (ch === '|' && !inCode) {
      out.push(cell);
      cell = '';
    } else cell += ch;
  }
  out.push(cell);
  return out.map((text) => readInline(text.trim()));
}

/** Only addresses a browser can open. Anything else stays as written. */
const WEB = /^https?:\/\/[^\s<>"]+$/i;
const BARE = /^https?:\/\/[^\s<>"')\]]*[^\s<>"')\].,;:!?]/i;

/** Reads the formatting inside a line: bold, italic, code, links. */
export function readInline(text: string): Inline[] {
  const out: Inline[] = [];
  let plain = '';
  const flush = () => {
    if (plain) out.push({ type: 'text', text: plain });
    plain = '';
  };
  const wrap = (type: 'strong' | 'em' | 'strike', inner: string) => {
    flush();
    out.push({ type, children: readInline(inner) });
  };

  let at = 0;
  while (at < text.length) {
    const rest = text.slice(at);
    const ch = rest[0] ?? '';

    if (ch === '\\' && /[\\`*_{}[\]()#+\-.!|~>]/.test(rest[1] ?? '')) {
      plain += rest[1];
      at += 2;
      continue;
    }

    if (ch === '`') {
      const ticks = /^`+/.exec(rest)?.[0] ?? '`';
      const end = rest.indexOf(ticks, ticks.length);
      if (end > 0) {
        flush();
        out.push({ type: 'code', text: rest.slice(ticks.length, end).replace(/\n/g, ' ').trim() });
        at += end + ticks.length;
        continue;
      }
    }

    if (ch === '[') {
      const link =
        /^\[((?:[^\]\\]|\\.)*)\]\(\s*<?((?:[^\s()<>]|\([^\s()]*\))+)>?(?:\s+"[^"]*")?\s*\)/.exec(
          rest,
        );
      if (link) {
        flush();
        const children = readInline(link[1] ?? '');
        const url = link[2] ?? '';
        // A link that is not a web address is shown as its words, not as a link.
        if (WEB.test(url)) out.push({ type: 'link', url, children });
        else out.push(...children);
        at += link[0].length;
        continue;
      }
    }

    if (ch === '<') {
      const auto = /^<(https?:\/\/[^\s<>]+)>/i.exec(rest);
      if (auto) {
        flush();
        out.push({
          type: 'link',
          url: auto[1] ?? '',
          children: [{ type: 'text', text: auto[1] ?? '' }],
        });
        at += auto[0].length;
        continue;
      }
    }

    if (ch === 'h' && (at === 0 || /[\s(]/.test(text[at - 1] ?? ''))) {
      const bare = BARE.exec(rest);
      if (bare) {
        flush();
        out.push({ type: 'link', url: bare[0], children: [{ type: 'text', text: bare[0] }] });
        at += bare[0].length;
        continue;
      }
    }

    if (ch === '*' || ch === '_') {
      // Underscores inside a word are part of a name (snake_case), not emphasis.
      const inWord = ch === '_' && /\w/.test(text[at - 1] ?? '');
      const strong =
        !inWord && new RegExp(`^\\${ch}\\${ch}(?=\\S)([\\s\\S]*?\\S)\\${ch}\\${ch}`).exec(rest);
      if (strong) {
        wrap('strong', strong[1] ?? '');
        at += strong[0].length;
        continue;
      }
      const em =
        !inWord &&
        new RegExp(`^\\${ch}(?=\\S)([^\\${ch}]*?\\S)\\${ch}${ch === '_' ? '(?!\\w)' : ''}`).exec(
          rest,
        );
      if (em) {
        wrap('em', em[1] ?? '');
        at += em[0].length;
        continue;
      }
    }

    if (ch === '~') {
      const strike = /^~~(?=\S)([\s\S]*?\S)~~/.exec(rest);
      if (strike) {
        wrap('strike', strike[1] ?? '');
        at += strike[0].length;
        continue;
      }
    }

    plain += ch;
    at += 1;
  }
  flush();
  return out;
}

/** The words alone, for places that cannot show formatting. */
export function plainText(nodes: Inline[]): string {
  return nodes.map((node) => ('text' in node ? node.text : plainText(node.children))).join('');
}
