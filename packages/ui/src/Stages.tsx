import { formatPhrase, formatRiskReason, type Locale } from '@aiview/engine';
import type {
  AutomationStage,
  CrewStage,
  DataStage,
  DesignStage,
  GameStage,
  KitchenStage,
  Lens,
  MediaStage,
  PlanStage,
  ResearchStage,
  SecurityStage,
  Stage,
  StageType,
  Touch,
} from '@aiview/protocol';
import type { ReactNode } from 'react';
import { t } from './strings';

interface Props<S> {
  stage: S;
  locale: Locale;
  lens: Lens;
  /** Shows the moment in the session something came from. */
  onJump(beatId: string): void;
}

/** What the main area can show: the session as it happens, everything that went by, or one stage. */
export type Tab = StageType | 'live' | 'history';

/** The ways to see a session: live, its history, and the stages it has. */
export function StageTabs({
  stages,
  current,
  locale,
  onPick,
}: {
  stages: Stage[];
  current: Tab;
  locale: Locale;
  onPick(tab: Tab): void;
}) {
  return (
    <nav className="av-stage-tabs" aria-label={t(locale, 'stage.label')}>
      {(['live', 'history', ...stages.map((stage) => stage.type)] as const).map((tab) => (
        <button key={tab} type="button" aria-pressed={tab === current} onClick={() => onPick(tab)}>
          {t(locale, `stage.${tab}`)}
        </button>
      ))}
    </nav>
  );
}

export function StageView(props: Props<Stage>) {
  const { stage } = props;
  return (
    <div className="av-stageview" data-stage={stage.type}>
      <div className="av-stageview-inner">
        <p className="av-stage-lead">{t(props.locale, `stage.${stage.type}.lead`)}</p>
        {body(props)}
      </div>
    </div>
  );
}

function body({ stage, ...rest }: Props<Stage>): ReactNode {
  switch (stage.type) {
    case 'kitchen':
      return <Kitchen stage={stage} {...rest} />;
    case 'research':
      return <Research stage={stage} {...rest} />;
    case 'plan':
      return <Plan stage={stage} {...rest} />;
    case 'data':
      return <Data stage={stage} {...rest} />;
    case 'automations':
      return <Automations stage={stage} {...rest} />;
    case 'design':
      return <Design stage={stage} {...rest} />;
    case 'media':
      return <Media stage={stage} {...rest} />;
    case 'game':
      return <Game stage={stage} {...rest} />;
    case 'security':
      return <Security stage={stage} {...rest} />;
    case 'crew':
      return <Crew stage={stage} {...rest} />;
  }
}

const actions = (count: number, locale: Locale) =>
  count === 1 ? t(locale, 'plan.action') : t(locale, 'plan.actions', { count });

function TouchMark({ touch, locale }: { touch: Touch; locale: Locale }) {
  if (touch === 'seen') return null;
  return (
    <span className="av-touch" data-touch={touch}>
      {t(locale, `touch.${touch}`)}
    </span>
  );
}

// ── App map ──────────────────────────────────────────────────────────────────

/** The path a visit takes through an app, left to right. The rest supports it. */
const PATH = ['pages', 'api', 'logic', 'data'] as const;

function Kitchen({ stage, locale, lens, onJump }: Props<KitchenStage>) {
  const path = stage.stations.filter((station) =>
    (PATH as readonly string[]).includes(station.area),
  );
  const around = stage.stations.filter(
    (station) => !(PATH as readonly string[]).includes(station.area),
  );
  const station = (entry: KitchenStage['stations'][number]) => (
    <section className="av-station" key={entry.area} data-area={entry.area}>
      <h3>{t(locale, `kitchen.${entry.area}`)}</h3>
      <p>{t(locale, `kitchen.${entry.area}.what`)}</p>
      <ul>
        {entry.items.map((item) => (
          <li key={item.file}>
            <button
              type="button"
              className="av-part"
              data-touch={item.touch}
              data-active={item.active || undefined}
              title={formatPhrase(item.role, locale)}
              onClick={() => onJump(item.beatId)}
            >
              <span className="av-part-name">{item.label}</span>
              <TouchMark touch={item.touch} locale={locale} />
              {lens !== 'explorer' && <span className="av-part-file">{item.file}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <>
      <p className="av-stage-sum">
        {[
          stage.made > 0 && t(locale, 'kitchen.made', { count: stage.made }),
          stage.changed > 0 && t(locale, 'kitchen.changed', { count: stage.changed }),
          stage.removed > 0 && t(locale, 'kitchen.removed', { count: stage.removed }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <div className="av-kitchen-path">{path.map(station)}</div>
      {around.length > 0 && <div className="av-kitchen-around">{around.map(station)}</div>}
    </>
  );
}

// ── Research ─────────────────────────────────────────────────────────────────

function Research({ stage, locale, lens, onJump }: Props<ResearchStage>) {
  return (
    <>
      <p className="av-stage-sum">
        {t(locale, 'research.sum', { read: stage.read, found: stage.found })}
      </p>
      <div className="av-research">
        <section>
          <h3>{t(locale, 'research.asked')}</h3>
          <ul className="av-questions">
            {stage.questions.map((question) => (
              <li key={question.beatId}>
                <button type="button" onClick={() => onJump(question.beatId)}>
                  <span>{question.query}</span>
                  <small>{t(locale, 'research.results', { count: question.results })}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3>{t(locale, 'research.sources')}</h3>
          <ul className="av-sources">
            {stage.sources.map((source) => {
              const read = source.pages.some((page) => page.read);
              return (
                <li key={source.site} data-read={read || undefined}>
                  <div className="av-source-head">
                    <span className="av-site-mark" aria-hidden="true">
                      {source.site.charAt(0).toUpperCase()}
                    </span>
                    <span className="av-site">{source.site}</span>
                    <span className="av-source-state">
                      {t(locale, read ? 'research.read' : 'research.unread')}
                    </span>
                  </div>
                  {source.pages.map((page) => (
                    <button
                      type="button"
                      className="av-source-page"
                      key={page.url}
                      onClick={() => page.beatId && onJump(page.beatId)}
                    >
                      <strong>{page.title}</strong>
                      {page.excerpt && <span>{page.excerpt}</span>}
                      {lens !== 'explorer' && <small>{page.url}</small>}
                    </button>
                  ))}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </>
  );
}

// ── Plan ─────────────────────────────────────────────────────────────────────

function Plan({ stage, locale }: Props<PlanStage>) {
  const total = stage.steps.length;
  return (
    <>
      <p className="av-stage-sum">
        {t(locale, 'plan.progress', { done: stage.done, total })}
        {stage.revisions > 1 && ` · ${t(locale, 'plan.revised', { count: stage.revisions })}`}
      </p>
      <div className="av-meter" aria-hidden="true">
        <span style={{ width: `${(stage.done / total) * 100}%` }} />
      </div>
      <ol className="av-journey">
        {stage.steps.map((step, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a plan's steps are told apart by their place
          <li key={index} data-status={step.status}>
            <span className="av-journey-mark" aria-hidden="true" />
            <div>
              <strong>{step.text}</strong>
              <small>
                {t(locale, `plan.${step.status}`)}
                {step.actions > 0 && ` · ${actions(step.actions, locale)}`}
              </small>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

// ── Data ─────────────────────────────────────────────────────────────────────

function Data({ stage, locale, lens, onJump }: Props<DataStage>) {
  return (
    <>
      <div className="av-tables">
        {stage.tables.map((table) => (
          <button
            type="button"
            className="av-table"
            key={table.name}
            data-touch={table.touch}
            onClick={() => onJump(table.beatId)}
          >
            <span className="av-table-head">
              <strong>{table.name}</strong>
              <TouchMark touch={table.touch} locale={locale} />
            </span>
            {table.columns.length > 0 ? (
              <span className="av-columns">
                {table.columns.map((column) => (
                  <span key={column.name} data-key={column.key || undefined}>
                    <span>{column.name}</span>
                    <small>{column.key ? t(locale, 'data.key') : column.kind}</small>
                  </span>
                ))}
              </span>
            ) : (
              <small className="av-table-empty">{t(locale, 'data.unknown')}</small>
            )}
          </button>
        ))}
      </div>
      {stage.actions.length > 0 && (
        <section className="av-ledger">
          <h3>{t(locale, 'data.done')}</h3>
          <ul>
            {stage.actions.map((action) => (
              <li key={action.beatId}>
                <button type="button" onClick={() => onJump(action.beatId)}>
                  <span className="av-chip" data-kind={action.kind}>
                    {t(locale, `data.${action.kind}`)}
                  </span>
                  <span>
                    {action.table
                      ? t(locale, `data.${action.kind}.on`, { table: action.table })
                      : t(locale, `data.${action.kind}.plain`)}
                  </span>
                  {lens !== 'explorer' && <code>{action.text}</code>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

// ── Automations ──────────────────────────────────────────────────────────────

const pad = (value: string) => value.padStart(2, '0');

/** A schedule in words, for the shapes people actually write. Anything else is shown as written. */
export function scheduleWords(cron: string, locale: Locale): string {
  const [minute, hour, day, month, weekday] = cron.trim().split(/\s+/);
  if (weekday === undefined) return cron;
  const every = /^\*\/(\d+)$/;
  if (hour === '*' && day === '*' && month === '*' && weekday === '*') {
    const step = every.exec(minute ?? '');
    if (step) return t(locale, 'when.minutes', { count: step[1]! });
    if (/^\d+$/.test(minute ?? '')) return t(locale, 'when.hourly');
  }
  if (!/^\d+$/.test(minute ?? '') || !/^\d+$/.test(hour ?? '') || month !== '*') return cron;
  const time = `${pad(hour!)}:${pad(minute!)}`;
  if (day === '*' && weekday === '*') return t(locale, 'when.daily', { time });
  if (day === '*' && /^[0-7]$/.test(weekday)) {
    const name = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(
      // 4 January 1970 was a Sunday.
      new Date(Date.UTC(1970, 0, 4 + (Number(weekday) % 7))),
    );
    return t(locale, 'when.weekly', { day: name, time });
  }
  if (/^\d+$/.test(day ?? '') && weekday === '*')
    return t(locale, 'when.monthly', { day: day!, time });
  return cron;
}

function Automations({ stage, locale, lens, onJump }: Props<AutomationStage>) {
  return (
    <div className="av-flows">
      {stage.flows.map((flow) => (
        <section className="av-flow" key={`${flow.file}:${flow.name}`}>
          <button type="button" className="av-flow-head" onClick={() => onJump(flow.beatId)}>
            <strong>{flow.name}</strong>
            <TouchMark touch={flow.touch} locale={locale} />
            {lens !== 'explorer' && flow.file && <small>{flow.file}</small>}
          </button>
          <div className="av-flow-body">
            <div className="av-flow-when">
              <h3>{t(locale, 'flow.when')}</h3>
              <ul>
                {flow.triggers.length === 0 && <li>{t(locale, 'flow.unknown')}</li>}
                {flow.triggers.map((trigger, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: triggers have no identity of their own
                  <li key={index}>
                    {trigger.kind === 'schedule' && trigger.detail
                      ? scheduleWords(trigger.detail, locale)
                      : t(locale, `flow.${trigger.kind}`)}
                    {trigger.kind === 'schedule' && lens !== 'explorer' && (
                      <code>{trigger.detail}</code>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <div className="av-flow-does">
              <h3>{t(locale, 'flow.does')}</h3>
              <ol>
                {flow.steps.map((step, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: steps may repeat
                  <li key={index}>{step}</li>
                ))}
              </ol>
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}

// ── Look ─────────────────────────────────────────────────────────────────────

function Design({ stage, locale, lens, onJump }: Props<DesignStage>) {
  return (
    <>
      <section>
        <h3>{t(locale, 'design.colors')}</h3>
        <ul className="av-swatches">
          {stage.colors.map((color) => (
            <li key={color.value}>
              <span className="av-swatch" style={{ background: color.value }} />
              <code>{color.value}</code>
              {lens !== 'explorer' && (
                <small>{t(locale, 'design.uses', { count: color.uses })}</small>
              )}
            </li>
          ))}
        </ul>
      </section>
      {stage.fonts.length > 0 && (
        <section>
          <h3>{t(locale, 'design.fonts')}</h3>
          <ul className="av-fonts">
            {stage.fonts.map((font) => (
              <li key={font}>
                <span style={{ fontFamily: `"${font}", var(--sans)` }}>Aa</span>
                {font}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3>{t(locale, 'design.pieces')}</h3>
        <ul className="av-chips">
          {stage.pieces.map((piece) => (
            <li key={piece.file}>
              <button type="button" className="av-part" onClick={() => onJump(piece.beatId)}>
                <span className="av-part-name">{piece.name}</span>
                <TouchMark touch={piece.touch} locale={locale} />
                {lens !== 'explorer' && <span className="av-part-file">{piece.file}</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

// ── Media ────────────────────────────────────────────────────────────────────

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

function Media({ stage, locale, lens, onJump }: Props<MediaStage>) {
  return (
    <ul className="av-media">
      {stage.items.map((item) => (
        <li key={item.file}>
          <button
            type="button"
            data-touch={item.touch}
            title={item.file}
            onClick={() => onJump(item.beatId)}
          >
            <span className="av-media-tile" data-kind={item.kind} aria-hidden="true">
              <span />
            </span>
            <strong>{fileName(item.file)}</strong>
            <small>
              {t(locale, `media.${item.kind}`)}
              {item.touch !== 'seen' && ` · ${t(locale, `touch.${item.touch}`)}`}
            </small>
            {lens !== 'explorer' && <small className="av-part-file">{item.file}</small>}
          </button>
        </li>
      ))}
    </ul>
  );
}

// ── Game ─────────────────────────────────────────────────────────────────────

function Game({ stage, locale }: Props<GameStage>) {
  return (
    <>
      <p className="av-stage-sum">{t(locale, 'game.made_with', { engine: stage.engine })}</p>
      {stage.scenes.length > 0 && (
        <section>
          <h3>{t(locale, 'game.screens')}</h3>
          <ol className="av-screens">
            {stage.scenes.map((scene) => (
              <li key={scene}>
                <span className="av-screen" aria-hidden="true" />
                {scene.replace(/Scene$/, '')}
              </li>
            ))}
          </ol>
        </section>
      )}
      {stage.things.length > 0 && (
        <section>
          <h3>{t(locale, 'game.things')}</h3>
          <ul className="av-chips">
            {stage.things.map((thing) => (
              <li key={thing} className="av-thing">
                {thing}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3>{t(locale, 'game.played')}</h3>
        <ul className="av-chips">
          {stage.controls.length === 0 && <li className="av-thing">{t(locale, 'game.unknown')}</li>}
          {stage.controls.map((control) => (
            <li key={control} className="av-thing">
              {t(locale, `game.${control}`)}
            </li>
          ))}
        </ul>
      </section>
      {stage.assets > 0 && (
        <p className="av-stage-note">{t(locale, 'game.assets', { count: stage.assets })}</p>
      )}
    </>
  );
}

// ── Safety ───────────────────────────────────────────────────────────────────

function Security({ stage, locale, onJump }: Props<SecurityStage>) {
  const total = stage.tiers.reduce((sum, count) => sum + count, 0) || 1;
  return (
    <>
      <div className="av-tier-bar" aria-hidden="true">
        {stage.tiers.map((count, index) =>
          count > 0 ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: the four tiers are fixed
            <span key={index} data-tier={index + 1} style={{ flexGrow: count / total }} />
          ) : null,
        )}
      </div>
      <ul className="av-tier-key">
        {stage.tiers.map((count, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the four tiers are fixed
          <li key={index} data-tier={index + 1} data-none={count === 0 || undefined}>
            <strong>{count}</strong>
            {t(locale, `safety.tier.${(index + 1) as 1 | 2 | 3 | 4}`)}
          </li>
        ))}
      </ul>
      {stage.events.length > 0 && (
        <section className="av-ledger">
          <h3>{t(locale, 'safety.events')}</h3>
          <ul>
            {stage.events.map((event) => (
              <li key={event.beatId}>
                <button type="button" onClick={() => onJump(event.beatId)}>
                  <span className="av-chip" data-tier={event.tier}>
                    {event.blocked
                      ? t(locale, 'safety.stopped')
                      : t(locale, `approval.tier.${event.tier as 2 | 3 | 4}`)}
                  </span>
                  <span>{formatPhrase(event.phrase, locale)}</span>
                  <small>
                    {event.reasons.map((reason) => formatRiskReason(reason, locale)).join(' · ')}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(
        [
          ['secrets', stage.secrets],
          ['installs', stage.installs],
          ['sites', stage.sites],
        ] as const
      ).map(
        ([name, list]) =>
          list.length > 0 && (
            <section key={name}>
              <h3>{t(locale, `safety.${name}`)}</h3>
              <ul className="av-chips">
                {list.map((entry) => (
                  <li key={entry} className="av-thing">
                    {entry}
                  </li>
                ))}
              </ul>
            </section>
          ),
      )}
    </>
  );
}

// ── Crew ─────────────────────────────────────────────────────────────────────

function Crew({ stage, locale, onJump }: Props<CrewStage>) {
  return (
    <ul className="av-crew">
      {stage.members.map((member) => (
        <li key={member.agentId ?? 'main'} data-status={member.status}>
          <button
            type="button"
            disabled={!member.beatId}
            onClick={() => member.beatId && onJump(member.beatId)}
          >
            <span className="av-crew-head">
              <span
                className="av-dot"
                data-status={member.status === 'working' ? 'working' : 'idle'}
              />
              <strong>
                {member.agentId
                  ? (member.label ?? t(locale, 'beat.helper'))
                  : t(locale, 'crew.main')}
              </strong>
              <small>{t(locale, `crew.${member.status}`)}</small>
            </span>
            {member.task && <span className="av-crew-task">{member.task}</span>}
            {member.last && (
              <span className="av-crew-last">
                {formatPhrase(member.last, locale, member.status === 'working' ? 'now' : 'done')}
              </span>
            )}
            {member.actions > 0 && <small>{actions(member.actions, locale)}</small>}
          </button>
        </li>
      ))}
    </ul>
  );
}
