import { formatPhrase } from '@aiview/engine';
import { useAiview } from './store';
import { t } from './strings';

/**
 * The control room: every agent on this computer at once. Each card says what
 * that agent is doing, whether it needs the person, and what kinds of work the
 * session has turned into.
 */
export function Overview() {
  const sessions = useAiview((s) => s.sessions);
  const views = useAiview((s) => s.views);
  const select = useAiview((s) => s.select);
  const locale = useAiview((s) => s.locale);
  const waiting = sessions.reduce((sum, session) => sum + session.approvals, 0);

  return (
    <main className="av-stage av-overview">
      <header className="av-header" data-tauri-drag-region>
        <div className="av-header-text">
          <div className="av-meta">
            <span>{t(locale, 'overview.lead')}</span>
          </div>
          <h1 className="av-now" data-status={waiting > 0 ? 'needs_you' : undefined}>
            {waiting > 0
              ? t(locale, 'overview.needs', { count: waiting })
              : t(locale, 'overview.title')}
          </h1>
        </div>
      </header>
      <div className="av-stageview">
        <ul className="av-room">
          {sessions.map((session) => {
            const view = views[session.id];
            const plan = view?.stages.find((stage) => stage.type === 'plan');
            const last = view?.beats.findLast((beat) => beat.kind === 'talking' && !beat.actor);
            const now = session.paused
              ? t(locale, 'paused')
              : session.status === 'stuck'
                ? t(locale, 'status.stuck')
                : formatPhrase(session.now.phrase, locale, 'now');
            return (
              <li key={session.id}>
                <button
                  type="button"
                  data-status={session.status}
                  onClick={() => select(session.id)}
                >
                  <span className="av-room-head">
                    <span className="av-dot" data-status={session.status} />
                    <strong>{session.title || session.source.agent}</strong>
                    <small>
                      {session.source.agent}
                      {session.source.harness &&
                        ` · ${t(locale, 'via', { harness: session.source.harness })}`}
                    </small>
                  </span>
                  <span className="av-room-now">{now}</span>
                  {session.status === 'idle' && last?.text ? (
                    <span className="av-room-said">{last.text}</span>
                  ) : (
                    view?.beats.length === 0 && (
                      <span className="av-room-said">{t(locale, 'overview.none')}</span>
                    )
                  )}
                  {plan?.type === 'plan' && (
                    <span className="av-meter" aria-hidden="true">
                      <span style={{ width: `${(plan.done / plan.steps.length) * 100}%` }} />
                    </span>
                  )}
                  {view && view.stages.length > 0 && (
                    <span className="av-room-stages">
                      {view.stages.map((stage) => (
                        <span key={stage.type}>{t(locale, `stage.${stage.type}`)}</span>
                      ))}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </main>
  );
}
