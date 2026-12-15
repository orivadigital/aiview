import { formatPhrase, LOCALE_NAMES, LOCALES, type Locale } from '@aiview/engine';
import type { SessionSummary } from '@aiview/protocol';
import { useSyncExternalStore } from 'react';
import type { NarratorDesk } from './desk';
import { Mark } from './Mark';
import { type Theme, useAiview } from './store';
import { t } from './strings';

const THEMES: Theme[] = ['system', 'light', 'dark'];

interface Props {
  /** Opens the settings for explanations. Absent where the shell has none. */
  onSettings?: () => void;
  trouble?: NarratorDesk;
}

const never = () => () => {};

/** When this window opened. What last moved before then is from an earlier run. */
const OPENED = Date.now();

/** Something happening now, or that happened since the app was opened. */
const isCurrent = (session: SessionSummary) =>
  session.updatedAt >= OPENED || (session.status !== 'idle' && session.status !== 'ended');

export function Sidebar({ onSettings, trouble }: Props) {
  const narrator = useSyncExternalStore(trouble?.subscribe ?? never, () => trouble?.state());
  const problem =
    narrator?.trouble && narrator.trouble !== 'slow_down' && narrator.trouble !== 'unreachable'
      ? (`trouble.${narrator.trouble}` as const)
      : narrator?.spent
        ? ('trouble.spent' as const)
        : undefined;
  const sessions = useAiview((s) => s.sessions);
  const selected = useAiview((s) => s.selected);
  const select = useAiview((s) => s.select);
  const overview = useAiview((s) => s.overview);
  const showOverview = useAiview((s) => s.showOverview);
  const locale = useAiview((s) => s.locale);
  const theme = useAiview((s) => s.theme);
  const setTheme = useAiview((s) => s.setTheme);
  const setLocale = useAiview((s) => s.setLocale);

  const earlier = sessions.filter((session) => !isCurrent(session));
  const row = (session: SessionSummary) => (
    <AgentRow
      key={session.id}
      session={session}
      active={!overview && session.id === selected}
      onSelect={() => select(session.id)}
    />
  );

  return (
    <aside className="av-sidebar">
      <div className="av-brand" data-tauri-drag-region>
        <Mark size={26} />
        <span>AIView</span>
      </div>
      <nav className="av-agents" aria-label={t(locale, 'agents')}>
        {sessions.length > 1 && (
          <button
            type="button"
            className="av-all"
            data-active={overview}
            aria-current={overview ? 'true' : undefined}
            onClick={showOverview}
          >
            <span className="av-all-mark" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            {t(locale, 'overview.open')}
          </button>
        )}
        {sessions.filter(isCurrent).map(row)}
        {earlier.length > 0 && <span className="av-earlier">{t(locale, 'earlier')}</span>}
        {earlier.map(row)}
      </nav>
      {problem && (
        <button type="button" className="av-trouble" onClick={onSettings}>
          {t(locale, problem)}
        </button>
      )}
      <div className="av-prefs">
        {onSettings && (
          <button type="button" className="av-quiet" onClick={onSettings}>
            {t(locale, 'set.open')}
          </button>
        )}
        <button
          type="button"
          className="av-quiet"
          title={t(locale, 'theme.label')}
          onClick={() => setTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!)}
        >
          {t(locale, `theme.${theme}`)}
        </button>
        <select
          className="av-quiet av-language"
          value={locale}
          aria-label="Language"
          onChange={(event) => setLocale(event.currentTarget.value as Locale)}
        >
          {LOCALES.map((option) => (
            <option key={option} value={option}>
              {LOCALE_NAMES[option]}
            </option>
          ))}
        </select>
      </div>
    </aside>
  );
}

function AgentRow({
  session,
  active,
  onSelect,
}: {
  session: SessionSummary;
  active: boolean;
  onSelect: () => void;
}) {
  const locale = useAiview((s) => s.locale);
  const now = session.paused
    ? t(locale, 'paused')
    : session.status === 'stuck'
      ? t(locale, 'status.stuck')
      : formatPhrase(session.now.phrase, locale, 'now');
  return (
    <button
      type="button"
      className="av-agent"
      data-active={active}
      data-status={session.status}
      aria-current={active ? 'true' : undefined}
      onClick={onSelect}
    >
      <span className="av-dot" data-status={session.status} />
      <span className="av-agent-text">
        <span className="av-agent-title">{session.title || session.source.agent}</span>
        <span className="av-agent-now" key={now}>
          {now}
        </span>
      </span>
    </button>
  );
}
