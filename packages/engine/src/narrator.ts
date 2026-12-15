import type { Beat, CodeLine, CodeScene, Narration, TestCase } from '@aiview/protocol';
import type { Locale } from './phrases';
import { isSecretPath } from './risk';

/** `deep` is the fuller explanation a person asks for by hand; absent means the quick one. */
export type NarrationDepth = 'deep';

/** What a narrator is asked to explain. Everything it needs is in the request. */
export type NarrationRequest = (
  | {
      kind: 'code';
      locale: Locale;
      file: string;
      language: string;
      action: CodeScene['action'];
      lines: CodeLine[];
    }
  | { kind: 'tests'; locale: Locale; cases: TestCase[] }
  | { kind: 'thought'; locale: Locale; text: string }
) & { depth?: NarrationDepth };

/** How an explanation was asked for. */
export interface NarrationAsk {
  /** The person asked by hand. Then it is given even where it would not be offered unasked. */
  asked?: boolean;
  depth?: NarrationDepth;
}

/**
 * Something that can explain code, test runs and thoughts to a person in their
 * language: a model the person connected, or one running on their machine.
 *
 * AIView works without one. Then scenes show what rules alone can say (what a
 * file is for, why a test failed when the message is a known shape) and the
 * agent's own words stay in the language the agent wrote them in.
 */
export interface Narrator {
  id: string;
  explain(request: NarrationRequest): Promise<Narration | undefined>;
  /**
   * Whether this is worth explaining without being asked. A narrator that
   * costs the person money says no to what is trivial or over their budget.
   * Without it, everything looked at is explained.
   */
  wants?(request: NarrationRequest): boolean | Promise<boolean>;
}

/** The request for a beat, or nothing when there is nothing worth explaining. */
export function narrationRequest(
  beat: Beat,
  locale: Locale,
  depth?: NarrationDepth,
): NarrationRequest | undefined {
  const request = plainRequest(beat, locale);
  return request && depth ? { ...request, depth } : request;
}

function plainRequest(beat: Beat, locale: Locale): NarrationRequest | undefined {
  if (beat.status === 'running' || beat.status === 'waiting') return undefined;
  if (beat.kind === 'thinking' && beat.text) return { kind: 'thought', locale, text: beat.text };
  const scene = beat.scene;
  // What is inside a file of secrets is never handed to a narrator.
  if (scene?.type === 'code' && isSecretPath(scene.file)) return undefined;
  if (scene?.type === 'code' && scene.lines.length > 0 && scene.action !== 'deleted') {
    const { file, language, action, lines } = scene;
    return { kind: 'code', locale, file, language, action, lines };
  }
  if (scene?.type === 'tests' && scene.cases.length > 0)
    return { kind: 'tests', locale, cases: scene.cases };
  return undefined;
}

const MAX_CACHED = 400;

/**
 * Asks the narrator once per distinct request and remembers the answer, so the
 * same file explained in the same language is never paid for twice.
 */
export class NarrationCache {
  private readonly answers = new Map<string, Promise<Narration | undefined>>();

  constructor(private readonly narrator: Narrator) {}

  /**
   * The answer to a request. One nobody asked for by hand goes through only
   * if the narrator wants it, unless it was already answered.
   */
  async get(request: NarrationRequest, asked = true): Promise<Narration | undefined> {
    const key = JSON.stringify(request);
    const known = this.answers.get(key);
    if (known) return known;
    if (!asked && this.narrator.wants && !(await this.narrator.wants(request))) return undefined;
    // Two looks at the same thing while `wants` was deciding share one answer.
    const meanwhile = this.answers.get(key);
    if (meanwhile) return meanwhile;
    const answer = this.narrator.explain(request).catch(() => {
      // A failed explanation is not remembered: the next look tries again.
      this.answers.delete(key);
      return undefined;
    });
    this.answers.set(key, answer);
    if (this.answers.size > MAX_CACHED) this.answers.delete(this.answers.keys().next().value!);
    return answer;
  }
}
