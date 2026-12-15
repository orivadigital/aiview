import { formatPhrase, type Locale } from '@aiview/engine';
import type {
  BrowserScene,
  CodeScene,
  FindScene,
  Lens,
  PlanScene,
  Scene,
  TerminalScene,
  TestCase,
  TestsScene,
} from '@aiview/protocol';
import { type CSSProperties, memo, type ReactNode, useState } from 'react';
import { highlight } from './highlight';
import { t } from './strings';

interface Props<S extends Scene = Scene> {
  scene: S;
  lens: Lens;
  locale: Locale;
  /** The action is still happening, so the scene should be in motion. */
  live: boolean;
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

function Code({ scene, lens, locale }: Props<CodeScene>) {
  const [open, setOpen] = useState(false);
  const shown = open ? scene.lines : scene.lines.slice(0, COLLAPSED_LINES);
  const hidden = scene.lines.length - shown.length;
  const numbered = scene.lines.some((line) => line.n !== undefined);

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
        {scene.outline.length > 0 && (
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
        >
          {shown.map((line, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional and never reorder
            <span key={index} className="av-line" data-mark={line.mark} style={order(index)}>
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
        <Quiet onClick={() => setOpen(!open)}>
          {open ? t(locale, 'code.less') : t(locale, 'code.more', { count: hidden })}
        </Quiet>
      )}
    </figure>
  );
}

type Filter = TestCase['status'] | undefined;

function Tests({ scene, lens, locale, live }: Props<TestsScene>) {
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
          {cases.map((test, index) => (
            <li
              key={`${test.file ?? ''}/${test.name}`}
              data-status={test.status}
              style={order(index)}
            >
              <span className="av-mark" data-status={test.status} />
              <div>
                <span className="av-case-name">{test.name}</span>
                {test.count !== undefined && (
                  <span className="av-case-file">
                    {t(locale, 'tests.count', { count: test.count })}
                  </span>
                )}
                {test.file && lens !== 'explorer' && (
                  <span className="av-case-file">{test.file}</span>
                )}
                {test.message && <p className="av-case-why">{test.message}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}

function Browser({ scene, locale, live }: Props<BrowserScene>) {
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
                  </span>
                  <span className="av-result-title">{result.title}</span>
                  {result.snippet && <span className="av-snippet">{result.snippet}</span>}
                </Link>
              </li>
            ))}
          </ol>
        )}
        {scene.mode === 'page' && scene.state === 'done' && (
          <article>
            {scene.title && <h3>{scene.title}</h3>}
            {scene.excerpt && <p>{scene.excerpt}</p>}
          </article>
        )}
      </div>
    </figure>
  );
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
