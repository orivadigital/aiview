import type { NarrationRequest } from '@aiview/engine';

/** Files whose content explains itself or is not worth a model's time. */
const PLAIN =
  /\.(json|jsonc|ya?ml|toml|lock|md|mdx|txt|csv|tsv|svg|xml|ini|cfg|conf|log|snap|map)$|(^|\/)\.[^/]*$/i;

/**
 * Whether something is worth explaining without being asked. The rule of
 * thumb: explain what a person could not work out from the scene alone and
 * would want to know. The rest waits behind an "Explain" button.
 */
export function worth(request: NarrationRequest): boolean {
  if (request.depth) return true;
  if (request.kind === 'tests') return request.cases.some((test) => test.status === 'fail');
  if (request.kind === 'thought') return request.text.trim().length >= 160;
  if (request.action !== 'created' && request.action !== 'changed') return false;
  if (PLAIN.test(request.file)) return false;
  const written = request.lines.filter((line) => line.text.trim().length > 1);
  if (request.action === 'changed')
    return written.filter((line) => line.mark !== undefined).length >= 2;
  return written.length >= 4;
}

/** A place to keep small strings between runs. `localStorage` fits. */
export interface Keep {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function memoryKeep(): Keep {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

/** What explaining has cost today. */
export interface Usage {
  /** Local calendar day, `YYYY-MM-DD`. */
  day: string;
  /** Tokens sent and received. */
  input: number;
  output: number;
  /** Requests that reached the provider. */
  calls: number;
  /** Explanations served from memory instead of being paid for again. */
  reused: number;
}

const read = <T>(keep: Keep, key: string): T | undefined => {
  try {
    const raw = keep.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
};
const write = (keep: Keep, key: string, value: unknown) => {
  try {
    keep.setItem(key, JSON.stringify(value));
  } catch {
    // Full or refused storage costs a repeated explanation, nothing more.
  }
};

const dayOf = (now: number) => {
  const date = new Date(now);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
};

/** Counts tokens per day and says when the day's allowance is spent. */
export class Meter {
  constructor(
    private readonly keep: Keep,
    private readonly now: () => number = Date.now,
  ) {}

  today(): Usage {
    const day = dayOf(this.now());
    const usage = read<Usage>(this.keep, 'aiview.narrator.usage');
    return usage?.day === day ? usage : { day, input: 0, output: 0, calls: 0, reused: 0 };
  }

  spent(input: number, output: number): void {
    const usage = this.today();
    write(this.keep, 'aiview.narrator.usage', {
      ...usage,
      input: usage.input + input,
      output: usage.output + output,
      calls: usage.calls + 1,
    });
  }

  reused(): void {
    const usage = this.today();
    write(this.keep, 'aiview.narrator.usage', { ...usage, reused: usage.reused + 1 });
  }
}

const MAX_REMEMBERED = 300;

/** A short, stable name for a request. Collisions would need the same 53 bits and the same model. */
export function fingerprint(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Explanations kept between runs, so reopening the app does not pay for them again. */
export class Remembered<T> {
  constructor(private readonly keep: Keep) {}

  private names(): string[] {
    return read<string[]>(this.keep, 'aiview.narrator.index') ?? [];
  }

  get(name: string): T | undefined {
    return read<T>(this.keep, `aiview.narrator.told.${name}`);
  }

  set(name: string, value: T): void {
    const names = this.names().filter((known) => known !== name);
    names.push(name);
    // The oldest explanations make room for new ones.
    for (const old of names.splice(0, Math.max(0, names.length - MAX_REMEMBERED)))
      this.keep.removeItem(`aiview.narrator.told.${old}`);
    write(this.keep, `aiview.narrator.told.${name}`, value);
    write(this.keep, 'aiview.narrator.index', names);
  }
}
