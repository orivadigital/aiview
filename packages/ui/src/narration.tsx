import type { Locale, NarrationAsk } from '@aiview/engine';
import type { Beat, Narration } from '@aiview/protocol';
import {
  createContext,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { t } from './strings';

/** Asks for the explanation of one beat. Absent when nothing can explain. */
export type Narrate = (beatId: string, ask?: NarrationAsk) => Promise<Narration | undefined>;

export const NarrateContext = createContext<Narrate | undefined>(undefined);

export interface Told {
  narration?: Narration;
  /** An explanation was asked for and has not arrived yet. */
  explaining: boolean;
  /** The fuller explanation is the one showing. */
  deep?: boolean;
  /** Asks by hand: the quick explanation, or the fuller one. Absent when nothing can explain this. */
  ask?: (depth?: 'deep') => void;
}

const NOTHING: Told = { explaining: false };

/** How long something must stay on screen before it is explained. Scrolling past costs nothing. */
const DWELL_MS = 500;

/** True once the element has been on screen for a moment. Stays true after. */
function useSeen(ref: RefObject<Element | null>, enabled: boolean): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || seen || !element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(timer);
      if (entry?.isIntersecting) timer = setTimeout(() => setSeen(true), DWELL_MS);
    });
    observer.observe(element);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [ref, enabled, seen]);
  return seen;
}

/**
 * The explanation of a beat. Asked for only once the beat has settled and a
 * person is actually looking at it: explanations may cost the person tokens,
 * so nothing off screen or still changing is ever explained.
 */
export function useNarration(beat: Beat, ref: RefObject<Element | null>): Told {
  const narrate = useContext(NarrateContext);
  const settled = beat.status !== 'running' && beat.status !== 'waiting';
  const wanted =
    narrate !== undefined &&
    settled &&
    ((beat.kind === 'thinking' && Boolean(beat.text)) ||
      beat.scene?.type === 'code' ||
      beat.scene?.type === 'tests');
  const seen = useSeen(ref, wanted);
  const [told, setTold] = useState<Told>(NOTHING);
  /** Tells an answer that is still wanted from one that was overtaken. */
  const latest = useRef(0);

  const request = useCallback(
    (ask: NarrationAsk) => {
      if (!narrate) return;
      const mine = ++latest.current;
      setTold((before) => ({ ...before, explaining: true }));
      narrate(beat.id, ask).then(
        (narration) => {
          if (mine !== latest.current) return;
          // No answer to a request for more leaves the explanation already there in place.
          setTold((before) =>
            narration
              ? { narration, explaining: false, deep: ask.depth === 'deep' }
              : { ...before, explaining: false },
          );
        },
        () => mine === latest.current && setTold((before) => ({ ...before, explaining: false })),
      );
    },
    [narrate, beat.id],
  );

  // `lastSeq` changes when the beat does, so a changed beat is explained again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: lastSeq stands for the beat's content
  useEffect(() => {
    latest.current++;
    setTold(NOTHING);
    if (wanted && seen) request({});
  }, [wanted, seen, request, beat.lastSeq]);

  const ask = useCallback(
    (depth?: 'deep') => request({ asked: true, ...(depth ? { depth } : {}) }),
    [request],
  );
  return wanted ? { ...told, ask } : NOTHING;
}

/**
 * The quiet way to ask: "Explain" when nothing was explained, "Explain more"
 * once the quick explanation is there. Nothing while one is on its way.
 */
export function AskToExplain({ told, locale }: { told: Told; locale: Locale }) {
  if (!told.ask || told.explaining || told.deep) return null;
  const more = told.narration !== undefined;
  return (
    <button
      type="button"
      className="av-ask"
      onClick={() => told.ask!(more ? 'deep' : undefined)}
      title={t(locale, more ? 'told.more_hint' : 'told.ask_hint')}
    >
      {t(locale, more ? 'told.more' : 'told.ask')}
    </button>
  );
}
