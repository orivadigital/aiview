/** Which wire format a provider speaks. */
export type Wire = 'anthropic' | 'openai' | 'cli';

/** An agent app on the person's computer that they are already signed in to. */
export type LoginId = 'claude-code' | 'codex' | 'gemini-cli' | 'antigravity';

export type ProviderId = LoginId | 'anthropic' | 'openai' | 'google' | 'xai' | 'deepseek' | 'local';

/** One model at one setting: the quick explanation or the fuller one. */
export interface Tier {
  model: string;
  /**
   * Extra request fields that keep the model from spending tokens on
   * reasoning nobody will read. Each provider spells this differently.
   */
  extra?: Record<string, unknown>;
  /** The model reasons even at its lowest setting, so its answer needs headroom. */
  reasons?: boolean;
}

export interface Provider {
  id: ProviderId;
  name: string;
  wire: Wire;
  /** Where requests go. For `local` the person sets it. */
  baseUrl: string;
  /** Which field caps the answer's length. */
  cap: 'max_tokens' | 'max_completion_tokens';
  quick: Tier;
  deep: Tier;
  /** Where a person gets a key. */
  keysUrl?: string;
  /** No key is needed (a model running on the person's machine). */
  keyless?: boolean;
  /**
   * Explanations go through the agent app the person already uses, with the
   * login it already has: no key, nothing to set up. An empty model name means
   * "whatever that app uses by default".
   */
  login?: boolean;
}

/**
 * Defaults per provider: the light model for the quick explanation, the next
 * one up when the person asks for more. Model names and reasoning switches
 * were read from each provider's own documentation in December 2026. A person
 * can change either model in settings, and `listModels` tells them when a name
 * is no longer offered.
 */
const login = (id: LoginId, name: string, quick: string, deep: string): Provider => ({
  id,
  name,
  wire: 'cli',
  baseUrl: '',
  cap: 'max_tokens',
  quick: { model: quick },
  deep: { model: deep },
  login: true,
});

export const PROVIDERS: Record<ProviderId, Provider> = {
  // Model names here are the short names each app accepts on its command line.
  'claude-code': login('claude-code', 'Claude', 'haiku', 'sonnet'),
  // Codex and Antigravity pick the model of the person's plan; a name can still be typed in settings.
  codex: login('codex', 'Codex', '', ''),
  'gemini-cli': login('gemini-cli', 'Gemini', 'flash-lite', 'flash'),
  antigravity: login('antigravity', 'Antigravity', '', ''),
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    wire: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    cap: 'max_tokens',
    quick: { model: 'claude-haiku-5-5' },
    deep: { model: 'claude-sonnet-5-5' },
    keysUrl: 'https://platform.claude.com/settings/keys',
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    wire: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    cap: 'max_completion_tokens',
    quick: { model: 'gpt-6-luna', extra: { reasoning_effort: 'none' } },
    deep: { model: 'gpt-6.1-terra', extra: { reasoning_effort: 'none' } },
    keysUrl: 'https://platform.openai.com/api-keys',
  },
  google: {
    id: 'google',
    name: 'Google Gemini',
    wire: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    cap: 'max_completion_tokens',
    // Gemini has no light and middle pair: one model, two levels of effort. It cannot stop reasoning.
    quick: { model: 'gemini-4-hydrogen', extra: { reasoning_effort: 'low' }, reasons: true },
    deep: { model: 'gemini-4-hydrogen', extra: { reasoning_effort: 'medium' }, reasons: true },
    keysUrl: 'https://aistudio.google.com/apikey',
  },
  xai: {
    id: 'xai',
    name: 'xAI Grok',
    wire: 'openai',
    baseUrl: 'https://api.x.ai/v1',
    cap: 'max_completion_tokens',
    quick: { model: 'grok-4.3', extra: { reasoning_effort: 'none' } },
    // Only Grok 4.3 can stop reasoning; 4.7 goes no lower than `low`.
    deep: { model: 'grok-4.7', extra: { reasoning_effort: 'low' }, reasons: true },
    keysUrl: 'https://console.x.ai',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    wire: 'openai',
    baseUrl: 'https://api.deepseek.com',
    cap: 'max_tokens',
    quick: { model: 'deepseek-flash', extra: { thinking: { type: 'disabled' } } },
    deep: { model: 'deepseek-v4-pro', extra: { thinking: { type: 'disabled' } } },
    keysUrl: 'https://platform.deepseek.com/api_keys',
  },
  local: {
    id: 'local',
    name: 'Local model',
    wire: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    cap: 'max_tokens',
    quick: { model: '' },
    deep: { model: '' },
    keyless: true,
  },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

/** The ones that use a login the person already has, in the order they are offered. */
export const LOGIN_IDS = PROVIDER_IDS.filter((id) => PROVIDERS[id].login) as LoginId[];
