import type {
  AutomationFlow,
  AutomationStage,
  Beat,
  CrewStage,
  DataColumn,
  DataStage,
  DataTable,
  DesignStage,
  GameStage,
  KitchenArea,
  KitchenItem,
  KitchenStage,
  MediaItem,
  MediaStage,
  Phrase,
  PlanStage,
  ResearchStage,
  SecurityStage,
  Stage,
  SubagentView,
  Touch,
} from '@aiview/protocol';
import { basename, commandOf } from './describe';
import { isSecretPath } from './risk';
import { outlineOf } from './role';

type Input = Record<string, unknown>;

const inputOf = (beat: Beat): Input =>
  typeof beat.raw?.input === 'object' && beat.raw.input !== null ? (beat.raw.input as Input) : {};
const str = (value: unknown) => (typeof value === 'string' ? value : '');

/** What the agent wrote into a file in this beat, as far as the call says. */
function written(beat: Beat): string {
  const input = inputOf(beat);
  const parts = [str(input.content), str(input.new_string)];
  if (Array.isArray(input.edits))
    for (const edit of input.edits as Input[]) parts.push(str(edit.new_string));
  return parts.filter(Boolean).join('\n');
}

/** Everything known of a file's text from this beat: what was written, or what was read. */
function textOf(beat: Beat): string {
  const own = written(beat);
  if (own) return own;
  return beat.scene?.type === 'code' && beat.scene.action === 'read' ? str(beat.raw?.output) : '';
}

const TOUCH: Record<string, Touch> = {
  created: 'new',
  changed: 'changed',
  read: 'seen',
  deleted: 'removed',
};
/** A file made and then edited is still new; one only looked at becomes changed when edited. */
function combine(before: Touch | undefined, now: Touch): Touch {
  if (!before || now === 'removed') return now;
  if (before === 'new') return 'new';
  if (now === 'seen') return before;
  return now;
}

interface FileSeen {
  file: string;
  role: Phrase;
  language: string;
  touch: Touch;
  times: number;
  active: boolean;
  beatId: string;
  /** Text the agent wrote into it, newest last. */
  wrote: string;
  /** Text known from reading it. */
  read: string;
}

function filesOf(beats: Beat[]): FileSeen[] {
  const files = new Map<string, FileSeen>();
  for (const beat of beats) {
    const scene = beat.scene;
    if (scene?.type !== 'code') continue;
    const touch = TOUCH[scene.action] ?? 'seen';
    const known = files.get(scene.file);
    const own = written(beat);
    if (known) {
      known.touch = combine(known.touch, touch);
      known.times += touch === 'seen' ? 0 : 1;
      known.active = beat.status === 'running';
      known.beatId = beat.id;
      known.role = scene.role;
      if (own) known.wrote = `${known.wrote}\n${own}`;
      else if (touch === 'seen') known.read = str(beat.raw?.output);
    } else {
      files.set(scene.file, {
        file: scene.file,
        role: scene.role,
        language: scene.language,
        touch,
        times: touch === 'seen' ? 0 : 1,
        active: beat.status === 'running',
        beatId: beat.id,
        wrote: own,
        read: touch === 'seen' ? str(beat.raw?.output) : '',
      });
    }
  }
  return [...files.values()];
}

const worked = (file: FileSeen) => file.touch !== 'seen';

// ── Kitchen ──────────────────────────────────────────────────────────────────

const AREAS: [KitchenArea, RegExp][] = [
  ['tests', /^role\.test$/],
  ['api', /^role\.(api|api_route|api_route\.methods|middleware|entry)$/],
  ['pages', /^role\.(page|page\.plain|layout|loading|error_page|html|component|hook)$/],
  ['data', /^role\.(schema|migration|sql|model)$/],
  ['look', /^role\.(styles|image)$/],
  ['setup', /^role\.(config|manifest|lockfile|docker|workflow|env|script)$/],
  ['docs', /^role\.(readme|docs)$/],
  ['logic', /./],
];
const AREA_ORDER: KitchenArea[] = [
  'pages',
  'api',
  'logic',
  'data',
  'look',
  'tests',
  'setup',
  'docs',
];

function kitchen(files: FileSeen[]): KitchenStage | undefined {
  const made = files.filter((file) => file.touch === 'new').length;
  const changed = files.filter((file) => file.touch === 'changed').length;
  const removed = files.filter((file) => file.touch === 'removed').length;
  const stations = new Map<KitchenArea, KitchenItem[]>();
  for (const file of files) {
    const area = AREAS.find(([, pattern]) => pattern.test(file.role.key))![0];
    const route = file.role.params?.route ?? file.role.params?.name;
    const item: KitchenItem = {
      file: file.file,
      label: typeof route === 'string' && route ? route : basename(file.file),
      role: file.role,
      touch: file.touch,
      times: file.times,
      active: file.active,
      beatId: file.beatId,
    };
    const list = stations.get(area);
    if (list) list.push(item);
    else stations.set(area, [item]);
  }
  // A map of one or two files says nothing a scene does not already say.
  const building = [...stations.entries()].filter(
    ([area, items]) =>
      area !== 'docs' && area !== 'setup' && items.some((item) => item.touch !== 'seen'),
  );
  const count = building.reduce((sum, [, items]) => sum + items.length, 0);
  if (made + changed + removed < 3 || building.length < 2 || count < 3) return undefined;
  return {
    type: 'kitchen',
    stations: AREA_ORDER.filter((area) => stations.has(area)).map((area) => ({
      area,
      // What was worked on first; what was only looked at after.
      items: stations
        .get(area)!
        .sort((a, b) => Number(a.touch === 'seen') - Number(b.touch === 'seen'))
        .slice(0, 12),
    })),
    made,
    changed,
    removed,
  };
}

// ── Research ─────────────────────────────────────────────────────────────────

function research(beats: Beat[]): ResearchStage | undefined {
  const questions: ResearchStage['questions'] = [];
  const sources = new Map<string, ResearchStage['sources'][number]>();
  const page = (site: string, url: string) => {
    let source = sources.get(site);
    if (!source) {
      source = { site, pages: [] };
      sources.set(site, source);
    }
    let found = source.pages.find((candidate) => candidate.url === url);
    if (!found) {
      found = { title: url, url, read: false, beatId: '' };
      source.pages.push(found);
    }
    return found;
  };
  for (const beat of beats) {
    const scene = beat.scene;
    if (scene?.type !== 'browser') continue;
    if (scene.mode === 'search') {
      if (scene.query)
        questions.push({ query: scene.query, results: scene.results.length, beatId: beat.id });
      for (const result of scene.results) {
        const found = page(result.site, result.url);
        found.title = result.title || found.title;
        found.beatId ||= beat.id;
        found.excerpt ??= result.snippet;
      }
    } else if (scene.url) {
      const found = page(scene.site ?? scene.url, scene.url);
      found.read = scene.state !== 'failed';
      found.beatId = beat.id;
      if (scene.title) found.title = scene.title;
      if (scene.excerpt) found.excerpt = scene.excerpt;
    }
  }
  const all = [...sources.values()];
  const read = all.reduce((sum, source) => sum + source.pages.filter((p) => p.read).length, 0);
  const found = all.reduce((sum, source) => sum + source.pages.length, 0);
  if (questions.length + read < 2) return undefined;
  // Sources the agent actually read come first.
  all.sort((a, b) => b.pages.filter((p) => p.read).length - a.pages.filter((p) => p.read).length);
  return {
    type: 'research',
    questions: questions.slice(-8),
    sources: all.slice(0, 12).map((source) => ({ ...source, pages: source.pages.slice(0, 5) })),
    read,
    found,
  };
}

// ── Plan ─────────────────────────────────────────────────────────────────────

function plan(beats: Beat[]): PlanStage | undefined {
  let revisions = 0;
  let last: Beat | undefined;
  const actions = new Map<string, number>();
  let doing: string | undefined;
  for (const beat of beats) {
    if (beat.scene?.type === 'plan') {
      revisions += beat.count;
      last = beat;
      doing = beat.scene.steps.find((step) => step.status === 'doing')?.text;
    } else if (doing && beat.kind !== 'talking' && beat.kind !== 'thinking' && !beat.actor) {
      actions.set(doing, (actions.get(doing) ?? 0) + beat.count);
    }
  }
  if (last?.scene?.type !== 'plan' || last.scene.steps.length < 2) return undefined;
  const steps = last.scene.steps.map((step) => ({ ...step, actions: actions.get(step.text) ?? 0 }));
  return {
    type: 'plan',
    steps,
    done: steps.filter((step) => step.status === 'done').length,
    revisions,
    beatId: last.id,
  };
}

// ── Data ─────────────────────────────────────────────────────────────────────

const SQL_TABLE =
  /create\s+table\s+(?:if\s+not\s+exists\s+)?["`[]?([A-Za-z_][\w.]*)["`\]]?\s*\(([\s\S]*?)\)\s*;/gi;
const PRISMA_MODEL = /^\s*model\s+([A-Za-z_]\w*)\s*\{([\s\S]*?)^\s*\}/gm;

/** The tables a piece of schema text defines, in SQL or in Prisma's language. */
export function tablesIn(text: string): { name: string; columns: DataColumn[] }[] {
  const tables: { name: string; columns: DataColumn[] }[] = [];
  for (const match of text.matchAll(PRISMA_MODEL)) {
    const columns: DataColumn[] = [];
    for (const line of match[2]!.split('\n')) {
      const field = /^\s*([A-Za-z_]\w*)\s+([A-Za-z_][\w.]*(?:\[\])?\??)(.*)$/.exec(line);
      if (!field || field[1]!.startsWith('@@')) continue;
      columns.push({
        name: field[1]!,
        kind: field[2]!,
        ...(/@id\b/.test(field[3]!) ? { key: true } : {}),
      });
    }
    tables.push({ name: match[1]!, columns: columns.slice(0, 12) });
  }
  for (const match of text.matchAll(SQL_TABLE)) {
    const columns: DataColumn[] = [];
    // Split on commas that are not inside brackets: `numeric(10, 2)` is one column.
    let depth = 0;
    let current = '';
    const pieces: string[] = [];
    for (const char of match[2]!) {
      if (char === '(') depth++;
      if (char === ')') depth--;
      if (char === ',' && depth === 0) {
        pieces.push(current);
        current = '';
      } else current += char;
    }
    pieces.push(current);
    for (const piece of pieces) {
      const column = /^\s*["`[]?([A-Za-z_]\w*)["`\]]?\s+([A-Za-z]+(?:\s*\([^)]*\))?)(.*)$/s.exec(
        piece,
      );
      if (!column || /^(primary|foreign|unique|constraint|check|key|index)$/i.test(column[1]!))
        continue;
      columns.push({
        name: column[1]!,
        kind: column[2]!.toLowerCase(),
        ...(/primary\s+key/i.test(column[3]!) ? { key: true } : {}),
      });
    }
    tables.push({ name: match[1]!.split('.').at(-1)!, columns: columns.slice(0, 12) });
  }
  return tables;
}

const MIGRATE =
  /\b(prisma\s+(migrate|db\s+push)|drizzle-kit\s+(push|migrate)|supabase\s+db\s+(push|reset)|alembic\s+upgrade|(rails|rake)\s+db:migrate|manage\.py\s+migrate|knex\s+migrate|sequelize(-cli)?\s+db:migrate|diesel\s+migration\s+run|sqlx\s+migrate\s+run)\b/i;
const SQL_STATEMENT =
  /\b(select\s[\s\S]+?\sfrom\s+["`]?([A-Za-z_][\w.]*)|insert\s+into\s+["`]?([A-Za-z_][\w.]*)|update\s+["`]?([A-Za-z_][\w.]*)["`]?\s+set|delete\s+from\s+["`]?([A-Za-z_][\w.]*)|(?:alter|drop|create|truncate)\s+table\s+(?:if\s+(?:not\s+)?exists\s+)?["`]?([A-Za-z_][\w.]*))/i;

function data(beats: Beat[], files: FileSeen[]): DataStage | undefined {
  const tables = new Map<string, DataTable>();
  for (const file of files) {
    if (
      !/^role\.(schema|migration|sql)$/.test(file.role.key) &&
      !/^(sql|prisma)$/.test(file.language)
    )
      continue;
    // What was read is the whole schema; what was written may be only the new part of it.
    for (const [text, touch] of [
      [file.read, 'seen'],
      [file.wrote, file.touch === 'seen' ? 'seen' : 'new'],
    ] as const) {
      for (const table of tablesIn(text)) {
        const known = tables.get(table.name);
        tables.set(table.name, {
          ...table,
          file: file.file,
          touch: known && touch === 'new' ? 'changed' : (known?.touch ?? touch),
          beatId: file.beatId,
          ...(known && touch === 'seen' ? { columns: known.columns } : {}),
        });
      }
    }
  }
  const actions: DataStage['actions'] = [];
  for (const beat of beats) {
    if (beat.raw?.toolKind !== 'execute' && beat.raw?.toolKind !== 'mcp') continue;
    const input = inputOf(beat);
    const command = commandOf(input) ?? str(input.query) ?? str(input.sql);
    if (!command) continue;
    if (MIGRATE.test(command)) {
      actions.push({ kind: 'migrate', text: command.slice(0, 160), beatId: beat.id });
      continue;
    }
    const statement = SQL_STATEMENT.exec(command);
    if (!statement) continue;
    const verb = statement[0].slice(0, 6).toLowerCase();
    const table = (statement[2] ?? statement[3] ?? statement[4] ?? statement[5] ?? statement[6])
      ?.split('.')
      .at(-1);
    actions.push({
      kind: verb === 'select' ? 'read' : /^(insert|update|delete)/.test(verb) ? 'write' : 'shape',
      text: statement[0].replace(/\s+/g, ' ').slice(0, 160),
      table,
      beatId: beat.id,
    });
    if (table && !tables.has(table) && verb !== 'drop t')
      tables.set(table, { name: table, columns: [], touch: 'seen', beatId: beat.id });
  }
  if (tables.size === 0 && actions.length < 2) return undefined;
  return { type: 'data', tables: [...tables.values()].slice(0, 16), actions: actions.slice(-10) };
}

// ── Automations ──────────────────────────────────────────────────────────────

/** A GitHub Actions workflow, read loosely: enough to say when it runs and what it does. */
export function readWorkflow(text: string): Pick<AutomationFlow, 'name' | 'triggers' | 'steps'> {
  const name = /^name:\s*["']?(.+?)["']?\s*$/m.exec(text)?.[1] ?? '';
  const triggers: AutomationFlow['triggers'] = [];
  const on = /^["']?on["']?:\s*(.*)$/m.exec(text);
  const block = on
    ? `${on[1]}\n${
        text
          .slice(on.index + on[0].length)
          .split('\n')
          .slice(1)
          .join('\n')
          .split(/^\S/m)[0]
      }`
    : '';
  if (/\bpush\b/.test(block)) triggers.push({ kind: 'push' });
  if (/\bpull_request(_target)?\b/.test(block)) triggers.push({ kind: 'pull_request' });
  for (const cron of block.matchAll(/cron:\s*["']([^"']+)["']/g))
    triggers.push({ kind: 'schedule', detail: cron[1] });
  if (/\bworkflow_dispatch\b/.test(block)) triggers.push({ kind: 'manual' });
  if (/\b(release|issues|issue_comment|workflow_run|repository_dispatch)\b/.test(block))
    triggers.push({ kind: 'event' });
  const steps: string[] = [];
  const borrowed: string[] = [];
  for (const line of text.split('\n')) {
    const named = /^\s*-\s*name:\s*["']?(.+?)["']?\s*$/.exec(line);
    const run = /^\s*-\s*run:\s*(.+)$/.exec(line);
    const uses = /^\s*-\s*uses:\s*([^@\s]+)/.exec(line);
    const step = named?.[1] ?? run?.[1];
    if (step && !/^[|>]/.test(step)) steps.push(step);
    else if (uses) borrowed.push(uses[1]!);
  }
  // Ready-made steps (`uses:`) are plumbing; they are listed only when nothing else is.
  if (steps.length === 0) steps.push(...borrowed);
  return { name, triggers, steps: steps.slice(0, 8) };
}

function automations(beats: Beat[], files: FileSeen[]): AutomationStage | undefined {
  const flows: AutomationFlow[] = [];
  for (const file of files) {
    const text = file.wrote || file.read;
    if (file.role.key === 'role.workflow') {
      const flow = readWorkflow(text);
      flows.push({
        ...flow,
        name: flow.name || basename(file.file).replace(/\.ya?ml$/, ''),
        file: file.file,
        touch: file.touch,
        beatId: file.beatId,
      });
    } else if (/(^|\/)vercel\.json$/.test(file.file) && /"crons"/.test(text)) {
      for (const cron of text.matchAll(
        /\{\s*"path":\s*"([^"]+)"\s*,\s*"schedule":\s*"([^"]+)"\s*\}/g,
      ))
        flows.push({
          name: cron[1]!,
          file: file.file,
          triggers: [{ kind: 'schedule', detail: cron[2] }],
          steps: [cron[1]!],
          touch: file.touch,
          beatId: file.beatId,
        });
    }
  }
  for (const beat of beats) {
    if (beat.raw?.toolKind !== 'execute') continue;
    const command = commandOf(inputOf(beat)) ?? '';
    // `(crontab -l; echo "0 8 * * 1 node report.js") | crontab -`
    if (!/\bcrontab\b/.test(command)) continue;
    for (const line of command.matchAll(/((?:[\d*/,-]+\s+){4}[\d*/,-]+)\s+([^"'\n)]+)/g))
      flows.push({
        name: line[2]!.trim(),
        triggers: [{ kind: 'schedule', detail: line[1]!.trim() }],
        steps: [line[2]!.trim()],
        touch: 'new',
        beatId: beat.id,
      });
  }
  return flows.length > 0 ? { type: 'automations', flows: flows.slice(0, 8) } : undefined;
}

// ── Design ───────────────────────────────────────────────────────────────────

const COLOR =
  /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b|(?:rgb|hsl|oklch)a?\([^)]{3,40}\)/g;
const FONT = /font-family:\s*["']?([^"',;}]+)/g;
const LOOKS = /^role\.(styles|page|page\.plain|layout|component|html|image)$/;
const GENERIC_FONT =
  /^(inherit|initial|unset|sans-serif|serif|monospace|system-ui|ui-[a-z-]+|var\(.*)$/i;

function design(files: FileSeen[]): DesignStage | undefined {
  const colors = new Map<string, number>();
  const fonts: string[] = [];
  const pieces: DesignStage['pieces'] = [];
  let styled = false;
  for (const file of files) {
    if (
      !worked(file) ||
      (!LOOKS.test(file.role.key) && !/tailwind\.config|theme\./.test(file.file))
    )
      continue;
    if (file.role.key === 'role.styles') styled = true;
    for (const match of file.wrote.matchAll(COLOR)) {
      const value = match[0].startsWith('#') ? match[0].toLowerCase() : match[0];
      colors.set(value, (colors.get(value) ?? 0) + 1);
    }
    for (const match of file.wrote.matchAll(FONT)) {
      const font = match[1]!.trim();
      if (font && !GENERIC_FONT.test(font) && !fonts.includes(font)) fonts.push(font);
    }
    const name = file.role.params?.name ?? file.role.params?.route;
    pieces.push({
      name: typeof name === 'string' && name ? name : basename(file.file),
      file: file.file,
      touch: file.touch,
      beatId: file.beatId,
    });
  }
  if (colors.size < 3 && !(styled && colors.size > 0)) return undefined;
  return {
    type: 'design',
    colors: [...colors.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([value, uses]) => ({ value, uses })),
    fonts: fonts.slice(0, 4),
    pieces: pieces.slice(0, 10),
  };
}

// ── Media ────────────────────────────────────────────────────────────────────

const MEDIA: [MediaItem['kind'], RegExp][] = [
  ['image', /\.(png|jpe?g|gif|webp|avif|svg|ico|heic|bmp|tiff?)$/i],
  ['video', /\.(mp4|mov|webm|mkv|avi|m4v)$/i],
  ['audio', /\.(mp3|wav|ogg|flac|m4a|aac)$/i],
  ['document', /\.(pdf|pptx?|docx?|xlsx?)$/i],
];
const mediaKind = (file: string) => MEDIA.find(([, pattern]) => pattern.test(file))?.[0];
const MAKERS =
  /^(ffmpeg|convert|magick|sips|sharp|cwebp|svgo|pngquant|optipng|yt-dlp|say|sox|curl|wget)$/;

function media(beats: Beat[], files: FileSeen[]): MediaStage | undefined {
  const items = new Map<string, MediaItem>();
  const put = (file: string, touch: Touch, beatId: string) => {
    const kind = mediaKind(file);
    if (!kind) return;
    const known = items.get(file);
    items.set(file, { file, kind, touch: combine(known?.touch, touch), beatId });
  };
  for (const file of files) put(file.file, file.touch, file.beatId);
  for (const beat of beats) {
    if (beat.raw?.toolKind !== 'execute') continue;
    const command = commandOf(inputOf(beat)) ?? '';
    for (const part of command.split(/&&|\|\||;|\|/)) {
      const words = part.trim().split(/\s+/);
      const program = basename(words[0] ?? '');
      const named = words.slice(1).filter((word) => !word.startsWith('-') && mediaKind(word));
      if (named.length === 0) continue;
      const removes = program === 'rm' || (program === 'git' && words[1] === 'rm');
      named.forEach((word, index) => {
        const file = word.replace(/^["']|["']$/g, '');
        // With a tool that makes media, the last file named is the one it makes.
        const made = MAKERS.test(program) && index === named.length - 1;
        put(file, removes ? 'removed' : made ? 'new' : 'seen', beat.id);
      });
    }
  }
  const all = [...items.values()];
  const acted = all.filter((item) => item.touch !== 'seen').length;
  if (acted === 0 || all.length < 2) return undefined;
  return { type: 'media', items: all.slice(0, 24) };
}

// ── Game ─────────────────────────────────────────────────────────────────────

const ENGINES: [string, RegExp][] = [
  ['Phaser', /\bPhaser\.|from\s+["']phaser["']/],
  ['Godot', /extends\s+(Node|CharacterBody|Area|Control|Sprite)|\[gd_scene/],
  ['Unity', /MonoBehaviour|using\s+UnityEngine/],
  ['pygame', /\bimport\s+pygame|pygame\.init/],
  ['three.js', /from\s+["']three["']|\bTHREE\./],
  ['PixiJS', /from\s+["']pixi\.js["']|\bPIXI\./],
  ['Kaplay', /from\s+["'](kaplay|kaboom)["']/],
  ['Bevy', /use\s+bevy::/],
  ['LÖVE', /function\s+love\.(load|update|draw)/],
  [
    'Canvas',
    /requestAnimationFrame\([\s\S]*getContext\(["']2d["']\)|getContext\(["']2d["']\)[\s\S]*requestAnimationFrame\(/,
  ],
];

function game(files: FileSeen[], mediaStage: MediaStage | undefined): GameStage | undefined {
  let engine: string | undefined;
  let beatId = '';
  const scenes: string[] = [];
  const things: string[] = [];
  const controls = new Set<GameStage['controls'][number]>();
  for (const file of files) {
    const text = file.wrote || file.read;
    if (!text) continue;
    const found = ENGINES.find(([, pattern]) => pattern.test(text))?.[0];
    if (!found) continue;
    engine ??= found;
    beatId = file.beatId;
    for (const name of outlineOf(text, 12)) {
      if (/scene|level|menu|screen|world|stage/i.test(name)) {
        if (!scenes.includes(name)) scenes.push(name);
      } else if (/^[A-Z]/.test(name) && !things.includes(name)) things.push(name);
    }
    if (
      /keyboard|keydown|KeyCode|cursors|Input\.Get(Key|Axis)|is_action_pressed|K_[A-Z]+/.test(text)
    )
      controls.add('keyboard');
    if (/pointerdown|mousedown|onclick|activePointer|MOUSEBUTTON/.test(text)) controls.add('mouse');
    if (/touchstart|touches\b/.test(text)) controls.add('touch');
    if (/gamepad|joystick/i.test(text)) controls.add('gamepad');
  }
  if (!engine) return undefined;
  return {
    type: 'game',
    engine,
    scenes: scenes.slice(0, 8),
    things: things.slice(0, 12),
    controls: [...controls],
    assets:
      mediaStage?.items.filter((item) => item.touch === 'new' || item.touch === 'changed').length ??
      0,
    beatId,
  };
}

// ── Security ─────────────────────────────────────────────────────────────────

const INSTALL =
  /\b(?:npm\s+(?:i|install|add)|pnpm\s+(?:add|install|i)|yarn\s+add|bun\s+add|pip3?\s+install|uv\s+(?:add|pip\s+install)|cargo\s+(?:add|install)|brew\s+install|go\s+get|gem\s+install|composer\s+require|apt(?:-get)?\s+install)\s+([^&|;\n]+)/g;

function security(beats: Beat[], files: FileSeen[]): SecurityStage | undefined {
  const tiers: [number, number, number, number] = [0, 0, 0, 0];
  const events: SecurityStage['events'] = [];
  const sites: string[] = [];
  const installs: string[] = [];
  let blocked = 0;
  for (const beat of beats) {
    if (beat.actor || beat.kind === 'talking' || beat.kind === 'thinking') continue;
    tiers[beat.risk.tier - 1]! += beat.count;
    const stopped = beat.status === 'blocked';
    if (stopped) blocked++;
    if (beat.risk.tier >= 2)
      events.push({
        beatId: beat.id,
        tier: beat.risk.tier,
        reasons: beat.risk.reasons,
        phrase: beat.phrase,
        blocked: stopped,
      });
    if (beat.scene?.type === 'browser') {
      const site = beat.scene.site;
      if (site && !sites.includes(site)) sites.push(site);
    }
    if (beat.raw?.toolKind === 'execute' && !stopped) {
      const command = commandOf(inputOf(beat)) ?? '';
      for (const match of command.matchAll(INSTALL))
        for (const name of match[1]!.split(/\s+/))
          if (name && !name.startsWith('-') && !/^[.~/]/.test(name) && !installs.includes(name))
            installs.push(name);
    }
  }
  const secrets = files.filter((file) => isSecretPath(file.file)).map((file) => file.file);
  if (events.length === 0 && secrets.length === 0 && installs.length === 0) return undefined;
  return {
    type: 'security',
    tiers,
    events: events.slice(-12),
    secrets: secrets.slice(0, 6),
    sites: sites.slice(0, 12),
    installs: installs.slice(0, 12),
    blocked,
  };
}

// ── Crew ─────────────────────────────────────────────────────────────────────

function crew(beats: Beat[], subagents: SubagentView[], working: boolean): CrewStage | undefined {
  if (subagents.length === 0) return undefined;
  const stats = new Map<string | undefined, { actions: number; last?: Beat }>();
  for (const beat of beats) {
    if (beat.actor || beat.kind === 'talking') continue;
    const stat = stats.get(beat.agentId) ?? { actions: 0 };
    stat.actions += beat.count;
    stat.last = beat;
    stats.set(beat.agentId, stat);
  }
  const member = (agentId: string | undefined) => {
    const stat = stats.get(agentId);
    return { actions: stat?.actions ?? 0, last: stat?.last?.phrase, beatId: stat?.last?.id };
  };
  return {
    type: 'crew',
    members: [
      { status: working ? 'working' : 'done', ...member(undefined) },
      ...subagents.map((agent) => ({ ...agent, ...member(agent.agentId) })),
    ],
  };
}

/**
 * The stages a session has something for, from its beats alone. Fixed rules,
 * no model: the same session always gives the same stages.
 */
export function buildStages(
  beats: Beat[],
  subagents: SubagentView[] = [],
  working = false,
): Stage[] {
  const files = filesOf(beats);
  const mediaStage = media(beats, files);
  const stages: (Stage | undefined)[] = [
    plan(beats),
    kitchen(files),
    research(beats),
    data(beats, files),
    design(files),
    mediaStage,
    game(files, mediaStage),
    automations(beats, files),
    crew(beats, subagents, working),
    security(beats, files),
  ];
  return stages.filter((stage): stage is Stage => stage !== undefined);
}
