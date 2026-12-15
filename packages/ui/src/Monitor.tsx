import { formatPhrase, type Locale } from '@aiview/engine';
import type { Beat, Lens, SessionView, Stage, StageType } from '@aiview/protocol';
import { BeatRow } from './Beat';
import { StageView } from './Stages';
import { t } from './strings';

/**
 * When one action belongs on several stages, the one that says most about what
 * is being made wins. The plan, the safety ledger and the crew are about the
 * whole session, so the screen only rests on them when nothing else fits.
 */
const ORDER: StageType[] = [
  'research',
  'data',
  'automations',
  'media',
  'game',
  'kitchen',
  'design',
  'crew',
  'plan',
  'security',
];

/** How far back to look for the stage of the moment. Further back is no longer "now". */
const RECENT = 8;

const mentions = new WeakMap<Stage, Set<string>>();

/** The beats a stage was built from. Every stage keeps them under `beatId`. */
function beatsOf(stage: Stage): Set<string> {
  const known = mentions.get(stage);
  if (known) return known;
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== 'object') return;
    for (const [name, inner] of Object.entries(value)) {
      if (name === 'beatId' && typeof inner === 'string') found.add(inner);
      else walk(inner);
    }
  };
  walk(stage);
  mentions.set(stage, found);
  return found;
}

/**
 * The stage that shows what the agent is on right now: the research while it
 * searches, the app map while it writes code, the tables while it works on
 * data. Decided by the latest action that any stage knows about.
 */
export function stageOfTheMoment(session: SessionView): Stage | undefined {
  const stages = ORDER.flatMap((type) => session.stages.filter((stage) => stage.type === type));
  if (stages.length === 0) return undefined;
  const recent = session.beats.slice(-RECENT).reverse();
  for (const beat of recent) {
    const stage = stages.find((candidate) => beatsOf(candidate).has(beat.id));
    if (stage) return stage;
  }
  return stages[0];
}

const shows = (beat: Beat) => beat.actor !== 'you' && Boolean(beat.scene || beat.text);

/**
 * What goes in the middle of the screen: the latest action that has something
 * to look at. A plain step ("ran a command") does not push the code it follows
 * off the screen; it is told in the header and in the trail below.
 */
export function beatOfTheMoment(session: SessionView): Beat | undefined {
  const beats = session.beats;
  for (let index = beats.length - 1; index >= 0 && index >= beats.length - 4; index--) {
    const beat = beats[index];
    if (beat && shows(beat)) return beat;
  }
  return beats.findLast((beat) => beat.actor !== 'you');
}

interface Props {
  session: SessionView;
  lens: Lens;
  locale: Locale;
  /** Shows a moment in the history. */
  onJump(beatId: string): void;
}

/**
 * The session as it happens: one action at a time, large, replaced by the next
 * as the agent moves on, next to the stage that action is adding to. Nothing
 * to scroll or pick; the history holds everything that went by.
 */
export function Monitor({ session, lens, locale, onJump }: Props) {
  const now = beatOfTheMoment(session);
  const stage = stageOfTheMoment(session);
  const asked = session.beats.findLast((beat) => beat.actor === 'you' && beat.text);
  const before = session.beats
    .filter((beat) => beat.actor !== 'you' && beat.kind !== 'talking' && beat.id !== now?.id)
    .slice(-3)
    // The newest first: the eye goes from what is on screen to what came right before it.
    .reverse();

  if (!now) {
    return (
      <div className="av-monitor" data-quiet>
        <p className="av-monitor-quiet">{t(locale, 'live.quiet')}</p>
      </div>
    );
  }

  return (
    <div className="av-monitor">
      <div className="av-monitor-grid" data-with-stage={stage ? '' : undefined}>
        <section className="av-monitor-now">
          {asked?.text && (
            <p className="av-monitor-asked" title={asked.text}>
              <span>{t(locale, 'live.asked')}</span> {asked.text}
            </p>
          )}
          {/* Keyed by the action, so each new one arrives instead of morphing out of the last. */}
          <ol className="av-monitor-beat" key={now.id}>
            <BeatRow beat={now} lens={lens} locale={locale} />
          </ol>
          {before.length > 0 && (
            <ul className="av-monitor-trail" aria-label={t(locale, 'live.before')}>
              {before.map((beat) => (
                <li key={beat.id}>
                  <button type="button" onClick={() => onJump(beat.id)}>
                    <span className="av-dot" data-status={beat.status} />
                    {formatPhrase(beat.phrase, locale, beat.status === 'running' ? 'now' : 'done')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        {stage && (
          <aside className="av-monitor-stage" key={stage.type}>
            <h2>{t(locale, `stage.${stage.type}`)}</h2>
            <StageView stage={stage} locale={locale} lens={lens} onJump={onJump} />
          </aside>
        )}
      </div>
    </div>
  );
}
