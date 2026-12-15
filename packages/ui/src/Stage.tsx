import { formatPhrase } from '@aiview/engine';
import { type Command, LENSES, type SessionView } from '@aiview/protocol';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ApprovalCard } from './Approval';
import { BeatRow } from './Beat';
import type { AiviewClient } from './client';
import { Monitor } from './Monitor';
import { type Narrate, NarrateContext } from './narration';
import { Overview } from './Overview';
import { StageTabs, StageView, type Tab } from './Stages';
import { useAiview } from './store';
import { t } from './strings';

export function Stage({ client }: { client: AiviewClient }) {
  const live = useAiview((s) => (s.selected ? s.views[s.selected] : undefined));
  const past = useAiview((s) => s.past);
  const setPast = useAiview((s) => s.setPast);
  const locale = useAiview((s) => s.locale);
  const lens = useAiview((s) => s.lens);
  const overview = useAiview((s) => s.overview);
  // The session as it happens comes first; the history and the stages are a click away.
  const [tab, setTab] = useState<Tab>('live');
  // The beat the person asked to be shown, from a stage. Counted so the same one can be asked twice.
  const [focus, setFocus] = useState<{ beatId: string; n: number }>();
  const sessionId = live?.id;
  const narrate = useMemo<Narrate | undefined>(
    () =>
      client.narrate && sessionId
        ? (beatId, ask) => client.narrate!(sessionId, beatId, locale, ask)
        : undefined,
    [client, sessionId, locale],
  );

  if (overview) return <Overview />;
  if (!live) {
    return (
      <main className="av-stage av-empty">
        <h1>{t(locale, 'empty.title')}</h1>
        <p>{t(locale, 'empty.body')}</p>
      </main>
    );
  }

  const session = past ?? live;
  // A stage is there only while the session has something for it.
  const stage = session.stages.find((candidate) => candidate.type === tab);
  const jump = (beatId: string) => {
    setTab('history');
    setFocus((before) => ({ beatId, n: (before?.n ?? 0) + 1 }));
  };
  const send = (command: Command) => void client.command(command);
  const goTo = async (seq: number | undefined) => {
    if (seq === undefined || seq >= live.lastSeq) return setPast(undefined);
    setPast(await client.view(live.id, seq));
  };

  return (
    <main className="av-stage" key={live.id}>
      <Header session={session} isPast={past !== undefined} onCommand={send} />
      <StageTabs
        stages={session.stages}
        current={stage ? stage.type : tab === 'history' ? 'history' : 'live'}
        locale={locale}
        onPick={setTab}
      />
      {stage ? (
        <StageView stage={stage} locale={locale} lens={lens} onJump={jump} />
      ) : (
        <NarrateContext value={narrate}>
          {tab === 'history' ? (
            <Stream session={session} follow={past === undefined} focus={focus} />
          ) : (
            <Monitor session={session} lens={lens} locale={locale} onJump={jump} />
          )}
        </NarrateContext>
      )}
      {!past &&
        live.approvals.map((approval) => (
          <ApprovalCard
            key={approval.approvalId}
            session={live}
            approval={approval}
            onCommand={send}
          />
        ))}
      <Timeline live={live} at={past?.lastSeq} onGo={goTo} />
    </main>
  );
}

function Header({
  session,
  isPast,
  onCommand,
}: {
  session: SessionView;
  isPast: boolean;
  onCommand(command: Command): void;
}) {
  const locale = useAiview((s) => s.locale);
  const lens = useAiview((s) => s.lens);
  const setLens = useAiview((s) => s.setLens);
  const now = isPast
    ? t(locale, 'past')
    : session.paused
      ? t(locale, 'paused')
      : session.status === 'stuck'
        ? t(locale, 'status.stuck')
        : formatPhrase(session.now.phrase, locale, 'now');
  const canPause = !isPast && session.capabilities.pause && session.status !== 'ended';
  const tokens = session.usage.inputTokens + session.usage.outputTokens;

  return (
    <header className="av-header" data-tauri-drag-region>
      <div className="av-header-text">
        <div className="av-meta">
          <span>{session.title}</span>
          <span>{session.source.agent}</span>
          {session.source.harness && (
            <span>{t(locale, 'via', { harness: session.source.harness })}</span>
          )}
          {session.source.connector === 'demo' && (
            <span className="av-tag">{t(locale, 'demo')}</span>
          )}
          {lens !== 'explorer' && session.status === 'idle' && (
            <span>{t(locale, `depth.${session.depth}`)}</span>
          )}
          {lens === 'engineer' && tokens > 0 && (
            <span>
              {t(locale, 'tokens', { count: tokens.toLocaleString(locale) })}
              {session.usage.costUsd > 0 && ` · $${session.usage.costUsd.toFixed(2)}`}
            </span>
          )}
        </div>
        <h1
          className="av-now"
          data-status={isPast ? 'past' : session.paused ? 'paused' : session.status}
          key={now}
        >
          {now}
        </h1>
      </div>
      {canPause && (
        <button
          type="button"
          className="av-pause"
          data-paused={session.paused || undefined}
          title={session.paused ? undefined : t(locale, 'paused.hint')}
          onClick={() =>
            onCommand({ type: session.paused ? 'resume' : 'pause', sessionId: session.id })
          }
        >
          <span aria-hidden="true" />
          {t(locale, session.paused ? 'resume' : 'pause')}
        </button>
      )}
      <fieldset className="av-lens" aria-label={t(locale, 'lens.label')}>
        <span className="av-lens-thumb" style={{ translate: `${LENSES.indexOf(lens) * 100}% 0` }} />
        {LENSES.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={option === lens}
            onClick={() => setLens(option)}
          >
            {t(locale, `lens.${option}`)}
          </button>
        ))}
      </fieldset>
    </header>
  );
}

function Stream({
  session,
  follow,
  focus,
}: {
  session: SessionView;
  follow: boolean;
  focus?: { beatId: string; n: number };
}) {
  const locale = useAiview((s) => s.locale);
  const lens = useAiview((s) => s.lens);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const count = session.beats.length;
  const last = session.beats.at(-1);

  // Stay at the newest beat unless the person scrolled up to read something.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when content changes
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !follow || !pinned.current) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    // Glide for a new beat; jump when a lot arrived at once (opening a long session).
    el.scrollTo({ top: el.scrollHeight, behavior: distance < 400 ? 'smooth' : 'instant' });
  }, [count, last, lens, follow]);

  // Asked for from a stage: bring that moment into view and mark it for a second.
  useEffect(() => {
    if (!focus) return;
    const row = scroller.current?.querySelector(`[data-beat="${CSS.escape(focus.beatId)}"]`);
    if (!row) return;
    pinned.current = false;
    row.scrollIntoView({ block: 'center' });
    row.setAttribute('data-found', '');
    const timer = setTimeout(() => row.removeAttribute('data-found'), 1600);
    return () => clearTimeout(timer);
  }, [focus]);

  // The decision card takes room from the stream when it appears; keep the latest beat in sight.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (pinned.current) el.scrollTo({ top: el.scrollHeight });
    });
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className="av-stream"
      ref={scroller}
      onScroll={(event) => {
        const el = event.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
    >
      <ol>
        {session.beats.map((beat) => (
          <BeatRow key={beat.id} beat={beat} lens={lens} locale={locale} />
        ))}
      </ol>
    </div>
  );
}

function Timeline({
  live,
  at,
  onGo,
}: {
  live: SessionView;
  at: number | undefined;
  onGo(seq: number | undefined): void;
}) {
  const locale = useAiview((s) => s.locale);
  if (live.checkpoints.length === 0) return null;
  const total = Math.max(live.lastSeq, 1);
  const position = ((at ?? live.lastSeq) / total) * 100;

  return (
    <footer className="av-timeline">
      <div className="av-track">
        <input
          type="range"
          min={1}
          max={total}
          value={at ?? total}
          aria-label={t(locale, 'timeline')}
          onChange={(event) => onGo(Number(event.currentTarget.value))}
        />
        <span className="av-track-fill" style={{ width: `${position}%` }} />
        {live.checkpoints.map((checkpoint) => (
          <button
            key={checkpoint.id}
            type="button"
            className="av-checkpoint"
            style={{ left: `${(checkpoint.seq / total) * 100}%` }}
            title={checkpoint.label}
            aria-label={checkpoint.label}
            onClick={() => onGo(checkpoint.seq)}
          />
        ))}
      </div>
      <button
        type="button"
        className="av-quiet"
        data-visible={at !== undefined}
        onClick={() => onGo(undefined)}
      >
        {t(locale, 'live')}
      </button>
    </footer>
  );
}
