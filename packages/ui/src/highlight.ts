export type TokenKind = 'comment' | 'string' | 'number' | 'keyword';
export interface Token {
  text: string;
  kind?: TokenKind;
}

const KEYWORDS = new Set(
  `import export from default const let var function return if else for while switch case break continue
  async await new class extends interface type enum try catch finally throw typeof in of as null undefined
  true false def fn pub use mod struct impl trait match self None True False and or not with lambda yield
  package func go defer chan map model`.split(/\s+/),
);
const SQL_KEYWORDS = new Set(
  `create table select insert update delete from where values into primary key not null references
  alter add column index drop join on and or order by group limit default unique`.split(/\s+/),
);

const HASH_COMMENTS = new Set(['python', 'shell', 'yaml', 'toml', 'ruby', 'docker']);

/**
 * Colours one line of code. Deliberately small: it knows comments, strings,
 * numbers and common keywords, which is what makes code readable at a glance.
 * It works line by line, so a comment spanning lines is only coloured on its first.
 */
export function highlight(line: string, language: string): Token[] {
  if (language === 'text' || language === 'markdown') return [{ text: line }];
  const comment = HASH_COMMENTS.has(language)
    ? '#.*'
    : language === 'sql'
      ? '--.*'
      : '\\/\\/.*|\\/\\*.*?(?:\\*\\/|$)';
  const pattern = new RegExp(
    `(${comment})|("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`)|(\\b\\d[\\d_.]*\\b)|([A-Za-z_$][\\w$]*)`,
    'g',
  );
  const tokens: Token[] = [];
  let last = 0;
  for (const match of line.matchAll(pattern)) {
    const index = match.index;
    const kind: TokenKind | undefined = match[1]
      ? 'comment'
      : match[2]
        ? 'string'
        : match[3]
          ? 'number'
          : (
                language === 'sql'
                  ? SQL_KEYWORDS.has(match[4]!.toLowerCase())
                  : KEYWORDS.has(match[4]!)
              )
            ? 'keyword'
            : undefined;
    if (!kind) continue;
    if (index > last) tokens.push({ text: line.slice(last, index) });
    tokens.push({ text: match[0], kind });
    last = index + match[0].length;
  }
  if (last < line.length) tokens.push({ text: line.slice(last) });
  return tokens;
}
