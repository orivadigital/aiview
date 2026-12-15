import type { NarrationRequest, Narrator } from '@aiview/engine';
import type { Narration } from '@aiview/protocol';
import { fingerprint, type Keep, Meter, memoryKeep, Remembered, type Usage, worth } from './policy';
import { parse } from './prompt';
import { PROVIDERS, type Provider, type ProviderId, type Tier } from './providers';
import { ask, ProviderError, type Run, type Send, type Trouble } from './wire';

export interface NarratorSettings {
  provider: ProviderId;
  /** Model names, when the person picked ones other than the defaults. */
  quickModel?: string;
  deepModel?: string;
  /** Where a local model listens. */
  baseUrl?: string;
  /**
   * Explain what is worth it as it comes on screen. Off: only when the person
   * presses "Explain".
   */
  unasked: boolean;
  /** Tokens a day that unasked explanations may use. Asked-for ones are never refused. */
  dailyTokens: number;
}

export const DEFAULT_SETTINGS: NarratorSettings = {
  provider: 'anthropic',
  unasked: true,
  dailyTokens: 200_000,
};

export interface NarratorState {
  usage: Usage;
  /** Unasked explanations stopped for today: the allowance is spent. */
  spent: boolean;
  trouble?: Trouble;
}

export interface NarratorOptions {
  settings: NarratorSettings;
  send: Send;
  /** Only when this process holds the key. The desktop app leaves it out. */
  key?: string;
  /** Runs an agent app on the person's computer, for a provider that uses their login. */
  run?: Run;
  /** Where usage and past explanations are kept between runs. */
  keep?: Keep;
  now?: () => number;
  /** Called when usage or trouble changes, for a meter in the interface. */
  onChange?: (state: NarratorState) => void;
}

/** How many requests may be on their way at once. More would only race each other to the rate limit. */
const AT_ONCE = 2;
/** After being told to slow down, unasked explanations wait this long. */
const BACK_OFF_MS = 60_000;
/** Troubles that will not fix themselves: wait for the person rather than fail on every scene. */
const STUCK = new Set<Trouble>(['key', 'model', 'missing', 'login']);

export interface ProviderNarrator extends Narrator {
  state(): NarratorState;
}

/** The provider with the person's own model names and address put in. */
export function resolve(settings: NarratorSettings): Provider {
  const provider = PROVIDERS[settings.provider];
  const tier = (base: Tier, model?: string): Tier => (model ? { ...base, model } : base);
  return {
    ...provider,
    baseUrl: (provider.keyless && settings.baseUrl) || provider.baseUrl,
    quick: tier(provider.quick, settings.quickModel),
    // A local setup with one model uses it for both.
    deep: tier(
      provider.deep,
      settings.deepModel ?? (provider.keyless ? settings.quickModel : undefined),
    ),
  };
}

/**
 * A narrator that asks the person's own AI. Everything here exists to make
 * that cheap: nothing trivial is explained unasked, nothing is explained
 * twice, inputs are trimmed, answers are capped, and a daily allowance stops
 * a busy day from becoming a bill.
 */
export function createNarrator(options: NarratorOptions): ProviderNarrator {
  const { settings, send, run } = options;
  const now = options.now ?? Date.now;
  const keep = options.keep ?? memoryKeep();
  const meter = new Meter(keep, now);
  const remembered = new Remembered<Narration>(keep);
  const provider = resolve(settings);

  let trouble: Trouble | undefined;
  let quietUntil = 0;
  let running = 0;
  const waiting: (() => void)[] = [];

  const tierOf = (request: NarrationRequest) => (request.depth ? provider.deep : provider.quick);
  const nameOf = (request: NarrationRequest) =>
    fingerprint(`${provider.id}/${tierOf(request).model}/${JSON.stringify(request)}`);
  const spent = () => {
    const usage = meter.today();
    return usage.input + usage.output >= settings.dailyTokens;
  };
  const state = (): NarratorState => ({
    usage: meter.today(),
    spent: spent(),
    ...(trouble ? { trouble } : {}),
  });
  const changed = () => options.onChange?.(state());

  /** Lets at most `AT_ONCE` requests through at a time. */
  const turn = async <T>(work: () => Promise<T>): Promise<T> => {
    if (running >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
    running++;
    try {
      return await work();
    } finally {
      running--;
      waiting.shift()?.();
    }
  };

  return {
    id: `provider:${provider.id}`,
    state,

    wants(request) {
      if (remembered.get(nameOf(request))) return true;
      if (!settings.unasked || !worth(request)) return false;
      if (trouble && STUCK.has(trouble)) return false;
      return !spent() && now() >= quietUntil;
    },

    async explain(request) {
      const name = nameOf(request);
      const known = remembered.get(name);
      if (known) {
        meter.reused();
        changed();
        return known;
      }
      const tier = tierOf(request);
      // An agent app without a model name uses its own default.
      if (!tier.model && !provider.login) {
        trouble = 'model';
        changed();
        return undefined;
      }
      return turn(async () => {
        try {
          const answer = await ask({ provider, tier, request, send, run, key: options.key });
          meter.spent(answer.input, answer.output);
          trouble = undefined;
          const narration = answer.text ? parse(request, answer.text) : undefined;
          // An answer that could not be used is remembered as nothing, by the engine, for this run only.
          if (narration) remembered.set(name, narration);
          return narration;
        } catch (error) {
          const status = error instanceof ProviderError ? error.status : 0;
          const known = error instanceof ProviderError ? error.trouble : undefined;
          trouble =
            known ??
            (status === 401 || status === 403
              ? 'key'
              : status === 404 || status === 400
                ? 'model'
                : status === 429
                  ? 'slow_down'
                  : 'unreachable');
          if (trouble === 'slow_down' || trouble === 'unreachable')
            quietUntil = now() + BACK_OFF_MS;
          throw error;
        } finally {
          changed();
        }
      });
    },
  };
}
