import { formatPhrase, formatRiskReason, type Locale } from '@aiview/engine';
import type { Beat, Lens } from '@aiview/protocol';
import { memo, useRef } from 'react';
import { Markdown } from './Markdown';
import { AskToExplain, useNarration } from './narration';
import { SceneView } from './Scene';
import { t } from './strings';

interface Props {
  beat: Beat;
  lens: Lens;
  locale: Locale;
}

const time = (ts: number, locale: Locale) =>
  new Date(ts).toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

/** One thing the agent did. Shows more of itself as the lens gets closer. */
export const BeatRow = memo(function BeatRow({ beat, lens, locale }: Props) {
  const row = useRef<HTMLLIElement>(null);
  const told = useNarration(beat, row);
  if (beat.actor === 'you') {
    return (
      <li className="av-beat av-asked" data-beat={beat.id}>
        <span className="av-eyebrow">{formatPhrase(beat.phrase, locale)}</span>
        <p>{beat.text}</p>
      </li>
    );
  }

  if (beat.kind === 'talking') {
    return (
      <li className="av-beat av-said" data-helper={beat.agentId ? '' : undefined}>
        <Markdown text={beat.text ?? ''} />
      </li>
    );
  }

  const running = beat.status === 'running';
  const headline = formatPhrase(
    beat.phrase,
    locale,
    running || beat.status === 'waiting' ? 'now' : 'done',
  );
  const note =
    beat.status === 'blocked'
      ? t(locale, 'beat.blocked')
      : beat.status === 'failed' && beat.kind !== 'waiting'
        ? t(locale, 'beat.failed')
        : beat.status === 'waiting'
          ? t(locale, 'beat.waiting')
          : undefined;
  // A thought is shown in the words of whoever explains it, or else in the agent's own.
  const thought = beat.kind === 'thinking' ? (told.narration?.summary ?? beat.text) : undefined;

  return (
    <li
      ref={row}
      className="av-beat"
      data-beat={beat.id}
      data-status={beat.status}
      data-tier={beat.risk.tier}
      data-helper={beat.agentId ? '' : undefined}
    >
      <span className="av-dot" data-status={beat.status} />
      <div className="av-beat-body">
        <div className="av-beat-line">
          <span className="av-headline">{headline}</span>
          {note && <span className="av-note">{note}</span>}
          {lens === 'engineer' && <time className="av-time">{time(beat.ts, locale)}</time>}
        </div>

        {beat.risk.tier > 1 && beat.risk.reasons.length > 0 && (
          <div className="av-why">
            {beat.risk.reasons.map((reason) => formatRiskReason(reason, locale)).join(' · ')}
          </div>
        )}

        {thought && (
          <blockquote className="av-thought" data-explaining={told.explaining || undefined}>
            <p key={thought}>{thought}</p>
            {lens !== 'explorer' && told.narration && beat.text && (
              <p className="av-original">{beat.text}</p>
            )}
            <AskToExplain told={told} locale={locale} />
          </blockquote>
        )}

        {beat.scene && (
          <SceneView scene={beat.scene} lens={lens} locale={locale} live={running} told={told} />
        )}

        {lens !== 'explorer' && !beat.scene && beat.facts.length > 0 && (
          <ul className="av-facts">
            {beat.facts.map((fact, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: facts are append-only and may repeat
              <li key={index} title={fact.value}>
                {fact.value}
              </li>
            ))}
          </ul>
        )}

        {lens === 'engineer' && beat.raw && (
          <div className="av-raw">
            {beat.raw.name && <code className="av-raw-name">{beat.raw.name}</code>}
            {beat.raw.input !== undefined && <pre>{JSON.stringify(beat.raw.input, null, 2)}</pre>}
            {beat.raw.output && <pre data-output>{beat.raw.output}</pre>}
          </div>
        )}
      </div>
    </li>
  );
});
