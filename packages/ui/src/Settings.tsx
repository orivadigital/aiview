import type { Locale } from '@aiview/engine';
import {
  DEFAULT_SETTINGS,
  LOGIN_IDS,
  type LoginId,
  type NarratorSettings,
  PROVIDER_IDS,
  PROVIDERS,
  type ProviderId,
  resolve,
} from '@aiview/narrator';
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { AppDesk, AppStatus, ControlDesk, ControlStatus, NarratorDesk } from './desk';
import { t } from './strings';

interface Props {
  desk: NarratorDesk;
  locale: Locale;
  onClose: () => void;
}

type Tab = 'explain' | 'control' | 'app';

/** What a person has to know about one agent: after connecting it, or always. */
const NOTES: Record<string, { key: Parameters<typeof t>[1]; always?: boolean }> = {
  codex: { key: 'ctl.note.codex' },
  pi: { key: 'ctl.note.pi' },
  antigravity: { key: 'ctl.note.antigravity', always: true },
};

/** Everything a person can set, in one quiet window: who explains, and what AIView may stop. */
export function Settings({
  narrator,
  control,
  app,
  locale,
  onClose,
}: {
  narrator?: NarratorDesk;
  control?: ControlDesk;
  app?: AppDesk;
  locale: Locale;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const tabs = (['explain', 'control', 'app'] as const).filter(
    (id) => ({ explain: narrator, control, app })[id],
  );
  const [tab, setTab] = useState<Tab>(tabs[0] ?? 'explain');
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="av-settings"
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && onClose()}
      onKeyDown={() => {}}
    >
      {tabs.length > 1 && (
        <div className="av-tabs" role="tablist">
          {tabs.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
            >
              {t(locale, `set.tab.${id}`)}
            </button>
          ))}
        </div>
      )}
      {tab === 'explain' && narrator && (
        <ExplainSettings desk={narrator} locale={locale} onClose={onClose} />
      )}
      {tab === 'control' && control && (
        <ControlSettings desk={control} locale={locale} onClose={onClose} />
      )}
      {tab === 'app' && app && <AppSettings desk={app} locale={locale} onClose={onClose} />}
    </dialog>
  );
}

/** AIView as a program: it stays in the tray, and may start with the computer. */
function AppSettings({
  desk,
  locale,
  onClose,
}: {
  desk: AppDesk;
  locale: Locale;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<AppStatus>();
  const [failed, setFailed] = useState<string>();
  const refresh = () => desk.status().then(setStatus, (error) => setFailed(String(error)));
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once when the screen opens
  useEffect(() => {
    void refresh();
  }, [desk]);

  const toggle = async (on: boolean) => {
    setFailed(undefined);
    try {
      await desk.setAutostart(on);
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error));
    }
    await refresh();
  };

  return (
    <div className="av-settings-body">
      <header>
        <h2>{t(locale, 'app.title')}</h2>
        <p>
          {t(
            locale,
            status && !status.available
              ? 'app.needs_app'
              : status && !status.stays
                ? 'app.no_tray'
                : 'app.about',
          )}
        </p>
      </header>

      <div className="av-field">
        <label className="av-switch">
          <input
            type="checkbox"
            checked={status?.autostart ?? false}
            disabled={!status?.available}
            onChange={(event) => void toggle(event.target.checked)}
          />
          <span>{t(locale, 'app.autostart')}</span>
        </label>
        <p className="av-hint">{t(locale, 'app.autostart_what')}</p>
      </div>

      {failed && (
        <p className="av-tried" data-state="failed">
          {t(locale, 'set.check_failed', { why: failed })}
        </p>
      )}

      <footer>
        <span />
        <button type="button" className="av-button av-primary" onClick={onClose}>
          {t(locale, 'ctl.done')}
        </button>
      </footer>
    </div>
  );
}

/** Which agents AIView may pause and answer for. Connecting is the person's choice, agent by agent. */
function ControlSettings({
  desk,
  locale,
  onClose,
}: {
  desk: ControlDesk;
  locale: Locale;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<Record<string, ControlStatus>>({});
  const [failed, setFailed] = useState<string>();
  const [ask, setAsk] = useState(desk.askBeforeRisky());

  const refresh = (agent: string) =>
    desk.status(agent).then(
      (next) => setStatus((before) => ({ ...before, [agent]: next })),
      (error) => setFailed(String(error)),
    );
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once when the screen opens
  useEffect(() => {
    for (const agent of desk.agents) void refresh(agent.id);
  }, [desk]);

  const toggle = async (agent: string, on: boolean) => {
    setFailed(undefined);
    try {
      await desk.connect(agent, on);
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error));
    }
    await refresh(agent);
  };

  return (
    <div className="av-settings-body">
      <header>
        <h2>{t(locale, 'ctl.title')}</h2>
        <p>{t(locale, 'ctl.about')}</p>
      </header>

      {desk.agents.map((agent) => {
        const now = status[agent.id];
        return (
          <div key={agent.id} className="av-field">
            <label className="av-switch">
              <input
                type="checkbox"
                checked={now?.connected ?? false}
                disabled={!now?.available}
                onChange={(event) => void toggle(agent.id, event.target.checked)}
              />
              <span>{t(locale, 'ctl.connect', { agent: agent.name })}</span>
            </label>
            <p className="av-hint">
              {now && !now.available
                ? t(locale, 'ctl.unavailable')
                : t(locale, now?.connected ? 'ctl.connected' : 'ctl.what', {
                    file: now?.settings ?? '',
                    agent: agent.name,
                  })}
            </p>
            {NOTES[agent.id] && (now?.connected || NOTES[agent.id]!.always) && (
              <p className="av-hint">{t(locale, NOTES[agent.id]!.key)}</p>
            )}
          </div>
        );
      })}

      <ul className="av-tiers">
        <li data-tier="1">
          <b>{t(locale, 'ctl.tier1')}</b>
          <span>{t(locale, 'ctl.tier1_what')}</span>
        </li>
        <li data-tier="2">
          <b>{t(locale, 'ctl.tier2')}</b>
          <span>{t(locale, 'ctl.tier2_what')}</span>
        </li>
        <li data-tier="3">
          <b>{t(locale, 'ctl.tier3')}</b>
          <span>{t(locale, ask ? 'ctl.tier3_ask' : 'ctl.tier3_agent')}</span>
        </li>
        <li data-tier="4">
          <b>{t(locale, 'ctl.tier4')}</b>
          <span>{t(locale, 'ctl.tier4_what')}</span>
        </li>
      </ul>

      <label className="av-switch">
        <input
          type="checkbox"
          checked={ask}
          onChange={(event) => {
            setAsk(event.target.checked);
            desk.setAskBeforeRisky(event.target.checked);
          }}
        />
        <span>{t(locale, 'ctl.ask_risky')}</span>
      </label>

      {failed && (
        <p className="av-tried" data-state="failed">
          {t(locale, 'set.check_failed', { why: failed })}
        </p>
      )}

      <footer>
        <span />
        <button type="button" className="av-button av-primary" onClick={onClose}>
          {t(locale, 'ctl.done')}
        </button>
      </footer>
    </div>
  );
}

type Check =
  | { state: 'idle' | 'checking' }
  | { state: 'ok'; missing: string[] }
  | { state: 'failed'; why: string };

const ALLOWANCES = [50_000, 200_000, 1_000_000];

/** Who explains, with which key, and how much it may spend. One screen, few choices. */
function ExplainSettings({ desk, locale, onClose }: Props) {
  const saved = desk.settings();
  const [on, setOn] = useState(saved !== undefined);
  const [draft, setDraft] = useState<NarratorSettings>(saved ?? DEFAULT_SETTINGS);
  const [hasKey, setHasKey] = useState<boolean>();
  const [logins, setLogins] = useState<LoginId[]>();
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

  // Someone setting this up for the first time starts on an app they are already signed in to.
  useEffect(() => {
    let current = true;
    desk.logins().then(
      (found) => {
        if (!current) return;
        setLogins(found);
        const first = found[0];
        if (!saved && first) setDraft((before) => ({ ...before, provider: first }));
      },
      () => current && setLogins([]),
    );
    return () => {
      current = false;
    };
  }, [desk, saved]);

  const ready = provider.login
    ? Boolean(logins?.includes(provider.id as LoginId))
    : provider.keyless
      ? Boolean(resolved.quick.model)
      : Boolean(hasKey || key.trim());
  const pick = (id: ProviderId) =>
    change({ provider: id, quickModel: undefined, deepModel: undefined });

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
    <form
      className="av-settings-body"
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
          <Field label={t(locale, 'set.login')}>
            <div className="av-choices">
              {LOGIN_IDS.map((id) => {
                const here = logins?.includes(id) ?? false;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={draft.provider === id}
                    disabled={!here}
                    title={here ? undefined : t(locale, 'set.login_none')}
                    onClick={() => pick(id)}
                  >
                    {PROVIDERS[id].name}
                  </button>
                );
              })}
            </div>
          </Field>

          <Field label={t(locale, 'set.provider')}>
            <div className="av-choices">
              {PROVIDER_IDS.filter((id) => !PROVIDERS[id].login).map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={draft.provider === id}
                  onClick={() => pick(id)}
                >
                  {id === 'local' ? t(locale, 'set.local') : PROVIDERS[id].name}
                </button>
              ))}
            </div>
          </Field>

          {provider.login ? (
            <p className="av-hint av-login-hint">
              {t(locale, 'set.login_hint', { name: provider.name })}
            </p>
          ) : provider.keyless ? (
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
                placeholder={
                  provider.keyless
                    ? 'qwen3:8b'
                    : provider.quick.model || t(locale, 'set.model_default')
                }
                onChange={(event) => change({ quickModel: event.target.value.trim() || undefined })}
                spellCheck={false}
              />
            </Field>
            <Field label={t(locale, 'set.deep')} hint={t(locale, 'set.deep_hint')}>
              <input
                value={draft.deepModel ?? resolved.deep.model}
                placeholder={provider.deep.model || t(locale, 'set.model_default')}
                onChange={(event) => change({ deepModel: event.target.value.trim() || undefined })}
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
