import type { Locale } from '@aiview/engine';
import {
  DEFAULT_SETTINGS,
  type NarratorSettings,
  PROVIDER_IDS,
  PROVIDERS,
  type ProviderId,
  resolve,
} from '@aiview/narrator';
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { NarratorDesk } from './desk';
import { t } from './strings';

interface Props {
  desk: NarratorDesk;
  locale: Locale;
  onClose: () => void;
}

type Check =
  | { state: 'idle' | 'checking' }
  | { state: 'ok'; missing: string[] }
  | { state: 'failed'; why: string };

const ALLOWANCES = [50_000, 200_000, 1_000_000];

/** Who explains, with which key, and how much it may spend. One screen, few choices. */
export function Settings({ desk, locale, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const saved = desk.settings();
  const [on, setOn] = useState(saved !== undefined);
  const [draft, setDraft] = useState<NarratorSettings>(saved ?? DEFAULT_SETTINGS);
  const [hasKey, setHasKey] = useState<boolean>();
  const [key, setKey] = useState('');
  const [check, setCheck] = useState<Check>({ state: 'idle' });
  const state = useSyncExternalStore(desk.subscribe, () => desk.state());

  const provider = PROVIDERS[draft.provider];
  const resolved = resolve(draft);
  const change = (patch: Partial<NarratorSettings>) => {
    setDraft((before) => ({ ...before, ...patch }));
    setCheck({ state: 'idle' });
  };

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    let current = true;
    setHasKey(undefined);
    setKey('');
    desk.hasKey(draft.provider).then(
      (has) => current && setHasKey(has),
      () => current && setHasKey(false),
    );
    return () => {
      current = false;
    };
  }, [desk, draft.provider]);

  const ready = provider.keyless ? Boolean(resolved.quick.model) : Boolean(hasKey || key.trim());

  /** Saves a newly pasted key before anything that needs it. */
  const storeKey = async () => {
    if (!key.trim()) return;
    await desk.setKey(draft.provider, key);
    setKey('');
    setHasKey(true);
  };

  const tryIt = async () => {
    setCheck({ state: 'checking' });
    try {
      await storeKey();
      const offered = await desk.models(draft);
      const wanted = [...new Set([resolved.quick.model, resolved.deep.model])].filter(Boolean);
      // A provider that lists nothing cannot say a name is wrong.
      const missing = offered.length > 0 ? wanted.filter((model) => !offered.includes(model)) : [];
      setCheck({ state: 'ok', missing });
    } catch (error) {
      setCheck({ state: 'failed', why: error instanceof Error ? error.message : String(error) });
    }
  };

  const done = async () => {
    try {
      if (on) await storeKey();
      desk.save(on && ready ? draft : undefined);
      onClose();
    } catch (error) {
      setCheck({ state: 'failed', why: error instanceof Error ? error.message : String(error) });
    }
  };

  const usage = state?.usage;
  const used = usage ? usage.input + usage.output : 0;

  return (
    <dialog
      ref={dialog}
      className="av-settings"
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && onClose()}
      onKeyDown={() => {}}
    >
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          void done();
        }}
      >
        <header>
          <h2>{t(locale, 'set.title')}</h2>
          <p>{t(locale, 'set.about')}</p>
        </header>

        <label className="av-switch">
          <input type="checkbox" checked={on} onChange={(event) => setOn(event.target.checked)} />
          <span>{t(locale, 'set.on')}</span>
        </label>

        {on && (
          <>
            <Field label={t(locale, 'set.provider')}>
              <div className="av-choices">
                {PROVIDER_IDS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={draft.provider === id}
                    onClick={() =>
                      change({
                        provider: id as ProviderId,
                        quickModel: undefined,
                        deepModel: undefined,
                      })
                    }
                  >
                    {id === 'local' ? t(locale, 'set.local') : PROVIDERS[id].name}
                  </button>
                ))}
              </div>
            </Field>

            {provider.keyless ? (
              <Field label={t(locale, 'set.address')} hint={t(locale, 'set.address_hint')}>
                <input
                  type="url"
                  value={draft.baseUrl ?? provider.baseUrl}
                  onChange={(event) => change({ baseUrl: event.target.value })}
                  spellCheck={false}
                />
              </Field>
            ) : (
              <Field
                label={t(locale, 'set.key')}
                hint={t(locale, hasKey ? 'set.key_saved' : 'set.key_hint')}
              >
                <div className="av-row">
                  <input
                    type="password"
                    value={key}
                    placeholder={hasKey ? '••••••••••••••••' : t(locale, 'set.key_paste')}
                    onChange={(event) => {
                      setKey(event.target.value);
                      setCheck({ state: 'idle' });
                    }}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {hasKey && (
                    <button
                      type="button"
                      className="av-quiet"
                      onClick={() => desk.forgetKey(draft.provider).then(() => setHasKey(false))}
                    >
                      {t(locale, 'set.key_forget')}
                    </button>
                  )}
                </div>
              </Field>
            )}

            <div className="av-pair">
              <Field label={t(locale, 'set.quick')} hint={t(locale, 'set.quick_hint')}>
                <input
                  value={draft.quickModel ?? provider.quick.model}
                  placeholder={provider.keyless ? 'qwen3:8b' : provider.quick.model}
                  onChange={(event) =>
                    change({ quickModel: event.target.value.trim() || undefined })
                  }
                  spellCheck={false}
                />
              </Field>
              <Field label={t(locale, 'set.deep')} hint={t(locale, 'set.deep_hint')}>
                <input
                  value={draft.deepModel ?? resolved.deep.model}
                  placeholder={provider.deep.model}
                  onChange={(event) =>
                    change({ deepModel: event.target.value.trim() || undefined })
                  }
                  spellCheck={false}
                />
              </Field>
            </div>

            <Field label={t(locale, 'set.when')}>
              <div className="av-choices">
                <button
                  type="button"
                  aria-pressed={draft.unasked}
                  onClick={() => change({ unasked: true })}
                >
                  {t(locale, 'set.when_auto')}
                </button>
                <button
                  type="button"
                  aria-pressed={!draft.unasked}
                  onClick={() => change({ unasked: false })}
                >
                  {t(locale, 'set.when_asked')}
                </button>
              </div>
              <p className="av-hint">
                {t(locale, draft.unasked ? 'set.when_auto_hint' : 'set.when_asked_hint')}
              </p>
            </Field>

            {draft.unasked && (
              <Field label={t(locale, 'set.allowance')} hint={t(locale, 'set.allowance_hint')}>
                <div className="av-choices">
                  {ALLOWANCES.map((tokens) => (
                    <button
                      key={tokens}
                      type="button"
                      aria-pressed={draft.dailyTokens === tokens}
                      onClick={() => change({ dailyTokens: tokens })}
                    >
                      {compact(tokens, locale)}
                    </button>
                  ))}
                </div>
              </Field>
            )}

            {usage && (
              <div className="av-usage" data-spent={state?.spent || undefined}>
                <div className="av-usage-bar">
                  <span style={{ width: `${Math.min(100, (used / draft.dailyTokens) * 100)}%` }} />
                </div>
                <p>
                  {t(locale, 'set.usage', {
                    used: compact(used, locale),
                    calls: usage.calls,
                    reused: usage.reused,
                  })}
                </p>
              </div>
            )}

            <p className="av-tried" data-state={check.state} aria-live="polite">
              {check.state === 'checking' && t(locale, 'set.checking')}
              {check.state === 'ok' &&
                (check.missing.length > 0
                  ? t(locale, 'set.check_missing', { models: check.missing.join(', ') })
                  : t(locale, 'set.check_ok'))}
              {check.state === 'failed' && t(locale, 'set.check_failed', { why: check.why })}
            </p>
          </>
        )}

        <footer>
          {on && (
            <button
              type="button"
              className="av-button"
              disabled={!ready || check.state === 'checking'}
              onClick={tryIt}
            >
              {t(locale, 'set.try')}
            </button>
          )}
          <span />
          <button type="button" className="av-button" onClick={onClose}>
            {t(locale, 'set.cancel')}
          </button>
          <button type="submit" className="av-button av-primary" disabled={on && !ready}>
            {t(locale, 'set.save')}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is the child
    <label className="av-field">
      <span>{label}</span>
      {children}
      {hint && <p className="av-hint">{hint}</p>}
    </label>
  );
}

const compact = (value: number, locale: Locale) =>
  new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
