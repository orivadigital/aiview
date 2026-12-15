import type { Beat, Narration } from '@aiview/protocol';
import { createContext, useContext, useEffect, useState } from 'react';

/** Asks for the explanation of one beat. Absent when nothing can explain. */
export type Narrate = (beatId: string) => Promise<Narration | undefined>;

export const NarrateContext = createContext<Narrate | undefined>(undefined);

export interface Told {
  narration?: Narration;
  /** An explanation was asked for and has not arrived yet. */
  explaining: boolean;
}

const NOTHING: Told = { explaining: false };

/**
 * The explanation of a beat, fetched once it has settled. While an action is
 * still running there is nothing final to explain, so nothing is asked.
 */
export function useNarration(beat: Beat): Told {
  const narrate = useContext(NarrateContext);
  const settled = beat.status !== 'running' && beat.status !== 'waiting';
  const wanted =
    settled &&
    (beat.kind === 'thinking' || beat.scene?.type === 'code' || beat.scene?.type === 'tests');
  const [told, setTold] = useState<Told>(NOTHING);

  // `lastSeq` changes when the beat does, so a changed beat is explained again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: lastSeq stands for the beat's content
  useEffect(() => {
    if (!narrate || !wanted) {
      setTold(NOTHING);
      return;
    }
    let current = true;
    setTold((before) => ({ narration: before.narration, explaining: true }));
    narrate(beat.id).then(
      (narration) => current && setTold({ narration, explaining: false }),
      () => current && setTold(NOTHING),
    );
    return () => {
      current = false;
    };
  }, [narrate, wanted, beat.id, beat.lastSeq]);

  return told;
}
