import { formatPhrase, type Locale } from '@aiview/engine';
import type {
  BrowserScene,
  CodeScene,
  FindScene,
  Lens,
  PageBlock,
  PlanScene,
  Scene,
  TerminalScene,
  TestCase,
  TestsScene,
} from '@aiview/protocol';
import { type CSSProperties, memo, type ReactNode, useState } from 'react';
import { highlight } from './highlight';
import { AskToExplain, type Told } from './narration';
import { t } from './strings';

interface Props<S extends Scene = Scene> {
  scene: S;
  lens: Lens;
  locale: Locale;
  /** The action is still happening, so the scene should be in motion. */
  live: boolean;
  /** The explanation of this scene in plain words, when there is a narrator. */
  told: Told;
}

/** Position in a staggered entrance. Capped so a long list never takes seconds. */
const order = (index: number) => ({ '--i': Math.min(index, 14) }) as CSSProperties;

/** What an action looks like: the code, the test run, the page, the plan. */
export const SceneView = memo(function SceneView(props: Props) {
  const { scene } = props;
  switch (scene.type) {
    case 'code':
      return <Code {...props} scene={scene} />;
    case 'tests':
      return <Tests {...props} scene={scene} />;
    case 'browser':
      return <Browser {...props} scene={scene} />;
    case 'terminal':
      return <Terminal {...props} scene={scene} />;
    case 'plan':
      return <Plan {...props} scene={scene} />;
    case 'find':
      return <Find {...props} scene={scene} />;
    default:
      return null;
  }
});

const COLLAPSED_LINES = 9;

function Code({ scene, lens, locale, told }: Props<CodeScene>) {
  const [open, setOpen] = useState(false);
  /** The part of the explanation being pointed at, as positions in the lines. */
  const [focus, setFocus] = useState<[number, number]>();
  const notes = told.narration?.notes.filter((note) => note.lines) ?? [];
  const unfolded = open || (focus !== undefined && focus[1] > COLLAPSED_LINES);
  const shown = unfolded ? scene.lines : scene.lines.slice(0, COLLAPSED_LINES);
  const hidden = scene.lines.length - shown.length;
  const numbered = scene.lines.some((line) => line.n !== undefined);
  const inFocus = (position: number) => focus && position >= focus[0] && position <= focus[1];

  return (
    <figure className="av-scene av-code" data-action={scene.action}>
      <figcaption>
        <p className="av-role">{formatPhrase(scene.role, locale)}</p>
        {lens !== 'explorer' && (
          <div className="av-scene-meta">
            <span className="av-path">{scene.file}</span>
            {scene.added > 0 && <span className="av-plus">+{scene.added}</span>}
            {scene.removed > 0 && <span className="av-minus">−{scene.removed}</span>}
          </div>
        )}
        <Explained told={told} locale={locale} title="told.code" />
        {notes.length > 0 && (
          <ol className="av-notes">
            {notes.map((note, index) => {
              const [from, to] = note.lines!;
              const active = focus?.[0] === from && focus?.[1] === to;
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: notes are positional
                <li key={index} style={order(index)}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFocus(active ? undefined : [from, to])}
                  >
                    <span className="av-note-n">{index + 1}</span>
                    {note.text}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        {scene.outline.length > 0 && lens !== 'explorer' && (
          <div className="av-outline">
            <span>{t(locale, 'code.defines')}</span>
            {scene.outline.map((name) => (
              <code key={name}>{name}</code>
            ))}
          </div>
        )}
      </figcaption>
      {shown.length > 0 && (
        <pre
          className="av-lines"
          data-numbered={numbered || undefined}
          data-clipped={hidden > 0 || undefined}
          data-focused={focus ? '' : undefined}
        >
          {shown.map((line, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional and never reorder
              key={index}
              className="av-line"
              data-mark={line.mark}
              data-focus={inFocus(index + 1) ? '' : undefined}
              style={order(index)}
            >
              {numbered && <span className="av-n">{line.n ?? ''}</span>}
              <span className="av-sign">
                {line.mark === 'add' ? '+' : line.mark === 'del' ? '−' : ''}
              </span>
              <span className="av-src">
                {highlight(line.text, scene.language).map((token, at) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: tokens are positional
                  <span key={at} data-token={token.kind}>
                    {token.text}
                  </span>
                ))}
                {'\n'}
              </span>
            </span>
          ))}
        </pre>
      )}
      {scene.lines.length > COLLAPSED_LINES && (
        <Quiet
          onClick={() => {
            setOpen(!unfolded);
            if (unfolded) setFocus(undefined);
          }}
        >
          {unfolded ? t(locale, 'code.less') : t(locale, 'code.more', { count: hidden })}
        </Quiet>
      )}
    </figure>
  );
}

/** The narrator's summary, or a quiet sign that it is on its way. */
function Explained({
  told,
  locale,
  title,
}: {
  told: Told;
  locale: Locale;
  title: 'told.code' | 'told.tests';
}) {
  if (!told.narration && !told.explaining) return <AskToExplain told={told} locale={locale} />;
  return (
    <div className="av-told" data-explaining={told.explaining || undefined}>
      <span className="av-told-title">
        {t(locale, told.explaining ? 'told.wait' : title)}
        <AskToExplain told={told} locale={locale} />
      </span>
      {told.narration && <p key={told.narration.summary}>{told.narration.summary}</p>}
    </div>
  );
}

type Filter = TestCase['status'] | undefined;

function Tests({ scene, lens, locale, live, told }: Props<TestsScene>) {
  const about = new Map(told.narration?.notes.map((note) => [note.test, note]));
  const running = live && scene.state === 'running';
  const total = scene.passed + scene.failed + scene.skipped;
  const [picked, setPicked] = useState<Filter>();
  // Failures are what a person needs to see; passes stay folded until asked for.
  const filter: Filter =
    picked ?? (scene.failed > 0 ? 'fail' : lens === 'explorer' && !running ? undefined : 'pass');
  const cases = running ? scene.cases : scene.cases.filter((test) => test.status === filter);

  const title = running
    ? t(locale, 'tests.running')
    : total === 0
      ? t(locale, scene.state === 'failed' ? 'tests.failed_plain' : 'tests.done_plain')
      : scene.failed > 0
        ? t(locale, 'tests.some_failed', { failed: scene.failed, total })
        : t(locale, 'tests.all_passed', { count: scene.passed });

  const share = (count: number) => ({ flexGrow: count }) as CSSProperties;
  const pill = (status: TestCase['status'], count: number, label: string) =>
    count > 0 && (
      <button
        type="button"
        className="av-pill"
        data-status={status}
        aria-pressed={!running && filter === status}
        onClick={() => setPicked(filter === status && picked ? undefined : status)}
      >
        <b>{count}</b> {label}
      </button>
    );

  return (
    <figure className="av-scene av-tests" data-state={running ? 'running' : scene.state}>
      <figcaption>
        <p className="av-scene-title">{title}</p>
        <div className="av-scene-meta">
          {scene.runner && lens !== 'explorer' && <span>{scene.runner}</span>}
          {scene.durationMs !== undefined && !running && (
            <span>{duration(scene.durationMs, locale)}</span>
          )}
        </div>
      </figcaption>
      {!running && (
        <figcaption className="av-tests-about">
          <Explained told={told} locale={locale} title="told.tests" />
          {!told.narration && !told.explaining && lens === 'explorer' && total > 0 && (
            <p className="av-scene-hint">{t(locale, 'tests.what')}</p>
          )}
        </figcaption>
      )}
      <div className="av-bar" data-running={running || undefined}>
        {total > 0 && (
          <>
            <span data-status="pass" style={share(scene.passed)} />
            <span data-status="fail" style={share(scene.failed)} />
            <span data-status="skip" style={share(scene.skipped)} />
          </>
        )}
      </div>
      {total > 0 && (
        <div className="av-pills">
          {pill('fail', scene.failed, t(locale, 'tests.failed'))}
          {pill('pass', scene.passed, t(locale, 'tests.passed'))}
          {pill('skip', scene.skipped, t(locale, 'tests.skipped'))}
        </div>
      )}
      {cases.length > 0 && (
        <ul className="av-cases">
          {cases.map((test, index) => {
            const note = about.get(test.name);
            const why = note?.why ?? (test.reason && formatPhrase(test.reason, locale));
            return (
              <li
                key={`${test.file ?? ''}/${test.name}`}
                data-status={test.status}
                style={order(index)}
              >
                <span className="av-mark" data-status={test.status} />
                <div>
                  {/* With an explanation, lead with what is checked; the test's own name follows. */}
                  <span className="av-case-name">{note?.text ?? test.name}</span>
                  {note && lens !== 'explorer' && <span className="av-case-file">{test.name}</span>}
                  {test.count !== undefined && (
                    <span className="av-case-file">
                      {t(locale, 'tests.count', { count: test.count })}
                    </span>
                  )}
                  {test.file && lens !== 'explorer' && (
                    <span className="av-case-file">{test.file}</span>
                  )}
                  {why && <p className="av-case-why">{why}</p>}
                  {test.message && (lens !== 'explorer' || !why) && (
                    <p className="av-case-raw">{test.message}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </figure>
  );
}

function Browser({ scene, locale, live }: Props<BrowserScene>) {
  const [open, setOpen] = useState(false);
  const loading = live && scene.state === 'loading';
  const address =
    scene.mode === 'search' ? scene.query : scene.url?.replace(/^https?:\/\/(www\.)?/, '');

  return (
    <figure className="av-scene av-browser" data-state={loading ? 'loading' : scene.state}>
      <div className="av-address" data-loading={loading || undefined}>
        <Glyph name={scene.mode === 'search' ? 'search' : 'lock'} />
        <span>{address}</span>
      </div>
      <div className="av-page">
        {loading && (
          <>
            <p className="av-scene-hint">
              {t(locale, scene.mode === 'search' ? 'browser.searching' : 'browser.loading')}
            </p>
            <div className="av-skeleton" />
            <div className="av-skeleton" />
            <div className="av-skeleton" />
          </>
        )}
        {scene.state === 'failed' && <p className="av-scene-hint">{t(locale, 'browser.failed')}</p>}
        {scene.state === 'done' && scene.mode === 'search' && scene.results.length === 0 && (
          <p className="av-scene-hint">{t(locale, 'browser.no_results')}</p>
        )}
        {scene.results.length > 0 && (
          <ol className="av-results">
            {scene.results.map((result, index) => (
              <li key={result.url} style={order(index)}>
                <Link url={result.url}>
                  <span className="av-site">
                    <i>{result.site.charAt(0).toUpperCase()}</i>
                    {result.site}
                    {result.opened && <em>{t(locale, 'browser.opened')}</em>}
                  </span>
                  <span className="av-result-title">{result.title}</span>
                  {result.snippet && <span className="av-snippet">{result.snippet}</span>}
                </Link>
              </li>
            ))}
          </ol>
        )}
        {scene.mode === 'page' && scene.state === 'done' && (
          <article className="av-reader" data-open={open || undefined}>
            {scene.title && <h3>{scene.title}</h3>}
            {scene.blocks.map((block, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: blocks are positional
              <Block key={index} block={block} />
            ))}
            {open && scene.more > 0 && (
              <p className="av-scene-hint">
                {t(locale, 'browser.more', { count: scene.more.toLocaleString(locale) })}
              </p>
            )}
          </article>
        )}
      </div>
      {scene.mode === 'page' && scene.state === 'done' && readingSize(scene.blocks) > 320 && (
        <Quiet onClick={() => setOpen(!open)}>
          {t(locale, open ? 'browser.less' : 'browser.read')}
        </Quiet>
      )}
    </figure>
  );
}

const readingSize = (blocks: PageBlock[]) =>
  blocks.reduce(
    (size, block) =>
      size +
      (block.type === 'list'
        ? block.items.join('').length + block.items.length * 40
        : block.type === 'table'
          ? block.rows.length * 90
          : block.text.length + 40),
    0,
  );

/** One piece of a page, set the way a reader view would set it. */
function Block({ block }: { block: PageBlock }) {
  switch (block.type) {
    case 'heading':
      return <h4>{block.text}</h4>;
    case 'text':
      return <p>{block.text}</p>;
    case 'quote':
      return <blockquote>{block.text}</blockquote>;
    case 'code':
      return <pre>{block.text}</pre>;
    case 'list':
      return (
        <ul>
          {block.items.map((item, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: items are positional
            <li key={index}>{item}</li>
          ))}
        </ul>
      );
    case 'table':
      return (
        <table>
          <tbody>
            {block.rows.map((row, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
              <tr key={index} data-head={index === 0 || undefined}>
                {row.map((cell, at) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
                  <td key={at}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
  }
}

function Terminal({ scene, lens, locale, live }: Props<TerminalScene>) {
  const running = live && scene.state === 'running';
  const [picked, setPicked] = useState<boolean>();
  // A failure is worth showing to anyone; otherwise raw output is for those who ask.
  const open = picked ?? (lens !== 'explorer' || scene.state === 'failed');
  const printed = scene.output.length > 0;

  return (
    <figure className="av-scene av-terminal" data-state={running ? 'running' : scene.state}>
      {lens !== 'explorer' && (
        <pre className="av-command">
          <span className="av-prompt">$</span> {scene.command}
          {running && <span className="av-caret" />}
        </pre>
      )}
      {open && printed && (
        <pre className="av-output">
          {scene.more > 0 && (
            <span className="av-scene-hint">
              {t(locale, 'terminal.more', { count: scene.more })}
              {'\n'}
            </span>
          )}
          {scene.output.join('\n')}
        </pre>
      )}
      {open && !printed && !running && lens !== 'explorer' && (
        <p className="av-scene-hint">{t(locale, 'terminal.silent')}</p>
      )}
      {printed && (lens === 'explorer' || picked !== undefined) && (
        <Quiet onClick={() => setPicked(!open)}>
          {t(locale, open ? 'terminal.hide' : 'terminal.show')}
        </Quiet>
      )}
    </figure>
  );
}

function Plan({ scene, locale }: Props<PlanScene>) {
  const done = scene.steps.filter((step) => step.status === 'done').length;
  return (
    <figure className="av-scene av-plan">
      <ol>
        {scene.steps.map((step, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: steps are positional
          <li key={index} data-status={step.status} style={order(index)}>
            <span className="av-check" data-status={step.status} />
            {step.text}
          </li>
        ))}
      </ol>
      {done > 0 && (
        <p className="av-scene-hint">
          {t(locale, 'plan.progress', { done, total: scene.steps.length })}
        </p>
      )}
    </figure>
  );
}

function Find({ scene, lens, locale, live }: Props<FindScene>) {
  const [picked, setPicked] = useState<boolean>();
  const open = picked ?? lens !== 'explorer';
  if (scene.matches.length === 0) {
    if (live || scene.state === 'running' || lens === 'explorer') return null;
    return (
      <figure className="av-scene av-find">
        <p className="av-scene-hint">{t(locale, 'find.none')}</p>
      </figure>
    );
  }
  return (
    <figure className="av-scene av-find">
      {open && (
        <ul>
          {scene.matches.map((match, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the same file can match more than once
            <li key={index} style={order(index)}>
              <span className="av-path">
                {match.file}
                {match.line !== undefined && `:${match.line}`}
              </span>
              {match.text && <code>{mark(match.text, scene.query)}</code>}
            </li>
          ))}
          {scene.more > 0 && (
            <li className="av-scene-hint">{t(locale, 'find.more', { count: scene.more })}</li>
          )}
        </ul>
      )}
      {lens === 'explorer' && (
        <Quiet onClick={() => setPicked(!open)}>
          {t(locale, open ? 'terminal.hide' : 'find.show')}
        </Quiet>
      )}
    </figure>
  );
}

/** Wraps the part of a line that matched the search. */
function mark(text: string, query: string): ReactNode {
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at === -1 || query === '') return text;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}

function duration(ms: number, locale: Locale): string {
  const value = ms < 1000 ? ms : ms / 1000;
  return `${value.toLocaleString(locale, { maximumFractionDigits: 1 })} ${ms < 1000 ? 'ms' : 's'}`;
}

function Quiet({ onClick, children }: { onClick(): void; children: ReactNode }) {
  return (
    <button type="button" className="av-more" onClick={onClick}>
      {children}
    </button>
  );
}

/**
 * How links leave the app. The desktop shell has no browser of its own, so it
 * replaces this; until it does, results there are shown without being links.
 */
let opener: ((url: string) => void) | undefined = (url) => {
  window.open(url, '_blank', 'noopener,noreferrer');
};
export function setLinkOpener(open: ((url: string) => void) | undefined): void {
  opener = open;
}
/** How a link leaves the app right now, if it can. */
export const linkOpener = () => opener;

function Link({ url, children }: { url: string; children: ReactNode }) {
  if (!opener || !/^https?:\/\//.test(url)) return <div className="av-result">{children}</div>;
  const open = opener;
  return (
    <button type="button" className="av-result" onClick={() => open(url)}>
      {children}
    </button>
  );
}

function Glyph({ name }: { name: 'search' | 'lock' }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="13"
      height="13"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {name === 'search' ? (
        <>
          <circle cx="7" cy="7" r="4.2" />
          <path d="m10.2 10.2 3 3" />
        </>
      ) : (
        <>
          <rect x="3.5" y="7" width="9" height="6" rx="1.6" />
          <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" />
        </>
      )}
    </svg>
  );
}
