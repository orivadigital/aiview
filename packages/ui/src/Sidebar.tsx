import { formatPhrase } from '@aiview/engine';
import type { SessionSummary } from '@aiview/protocol';
import { Mark } from './Mark';
import { type Theme, useAiview } from './store';
import { t } from './strings';

const THEMES: Theme[] = ['system', 'light', 'dark'];

export function Sidebar() {
  const sessions = useAiview((s) => s.sessions);
  const selected = useAiview((s) => s.selected);
  const select = useAiview((s) => s.select);
  const locale = useAiview((s) => s.locale);
  const theme = useAiview((s) => s.theme);
  const setTheme = useAiview((s) => s.setTheme);
  const setLocale = useAiview((s) => s.setLocale);

  return (
    <aside className="av-sidebar">
      <div className="av-brand" data-tauri-drag-region>
        <Mark size={26} />
        <span>AIView</span>
      </div>
      <nav className="av-agents" aria-label={t(locale, 'agents')}>
        {sessions.map((session) => (
          <AgentRow
            key={session.id}
            session={session}
            active={session.id === selected}
            onSelect={() => select(session.id)}
          />
        ))}
      </nav>
      <div className="av-prefs">
        <button
          type="button"
          className="av-quiet"
          title={t(locale, 'theme.label')}
          onClick={() => setTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!)}
        >
          {t(locale, `theme.${theme}`)}
        </button>
        <button
          type="button"
          className="av-quiet"
          onClick={() => setLocale(locale === 'en' ? 'pt-BR' : 'en')}
        >
          {locale === 'en' ? 'English' : 'Português'}
        </button>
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
  const now =
    session.status === 'stuck'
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
