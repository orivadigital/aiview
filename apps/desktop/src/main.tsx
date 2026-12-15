import '@fontsource-variable/inter';
import '@aiview/ui/styles.css';
import { grokBuild } from '@aiview/connector-acp';
import { antigravity } from '@aiview/connector-antigravity';
import { claudeCode } from '@aiview/connector-claude-code';
import { codex } from '@aiview/connector-codex';
import { gemini } from '@aiview/connector-gemini';
import { pi } from '@aiview/connector-pi';
import { DemoConnector, demoNarrator, Engine, LOCALES, type Locale } from '@aiview/engine';
import { isOwnQuestion } from '@aiview/narrator';
import { App, localClient, setLinkOpener, useAiview } from '@aiview/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { comeBackWhenNeeded, labelTray, nativeApp, previewApp } from './background';
import { askBeforeRisky, nativeControl, previewControl } from './control';
import { narratorDesk, nativeKeys } from './narrator';
import { inTauri, nativeFiles, nativeLines, openLink } from './native';
import { previewKeys } from './preview';
import { nativeStore, restoreSessions } from './store';

const params = new URLSearchParams(location.search);
const engine = new Engine({
  log: (level, message, detail) => console[level](message, detail ?? ''),
  // The installed app remembers sessions between runs. A browser preview does not.
  store: inTauri() ? nativeStore : undefined,
  // Asking an agent app to explain leaves a session in its records. That is AIView, not the agent.
  ignore: (event) => event.type === 'turn.started' && isOwnQuestion(event.prompt ?? ''),
});

if (inTauri()) {
  // The app window is not a browser: a link the person clicks opens in their own.
  setLinkOpener(openLink);
}
// Real agents: the Rust side follows the records each one already keeps and hands us the lines.
// Once the person connects an agent in Settings, its hooks also let them pause it and answer for
// it from here. Grok Build offers no hooks, so it is only watched.
const control = inTauri() ? nativeControl() : undefined;
if (control) {
  const options = {
    // Read at each call, so the switch in Settings takes effect at once.
    get askBeforeRisky() {
      return askBeforeRisky();
    },
  };
  engine.use(claudeCode(nativeLines('claude-code'), control.hooks('claude-code'), options));
  engine.use(codex(nativeLines('codex'), control.hooks('codex'), options));
  engine.use(gemini(nativeFiles('gemini'), control.hooks('gemini'), options));
  engine.use(pi(nativeLines('pi'), control.hooks('pi'), options));
  // Antigravity keeps no record AIView can read: it is seen and controlled through its hooks alone.
  engine.use(antigravity(control.hooks('antigravity'), options));
  engine.use(grokBuild(nativeLines('grok')));
}
// With nothing connected yet, or when asked, show the scripted agents.
if (!inTauri() || params.has('demo')) {
  engine.use(new DemoConnector({ speed: Number(params.get('speed')) || 1, extra: true }));
}

// Who explains: the person's own AI once they set it up. In the real app its key stays in the
// system keychain. In a browser preview there is no keychain, so settings can be seen but not used.
const desk = narratorDesk(engine, inTauri() ? nativeKeys : previewKeys);
// Until then the demo explains its own scenes from a script. `?narrator=off` shows it without one.
if (!engine.narrates && (!inTauri() || params.has('demo')) && params.get('narrator') !== 'off')
  // `?narrator=ask` explains only when the Explain button is pressed.
  engine.narrateWith(demoNarrator(600, params.get('narrator') !== 'ask'));

// Handy for screenshots and docs: ?theme=dark&lens=builder&lang=pt-BR
const preset = useAiview.getState();
const theme = params.get('theme');
const lens = params.get('lens');
const lang = params.get('lang');
if (theme === 'light' || theme === 'dark') preset.setTheme(theme);
if (lens === 'explorer' || lens === 'builder' || lens === 'engineer') preset.setLens(lens);
if (LOCALES.includes(lang as Locale)) preset.setLocale(lang as Locale);

// Earlier sessions come back first, so a session re-read from an agent's records replaces its old self.
void (inTauri() ? restoreSessions(engine) : Promise.resolve())
  .catch((error) => console.warn('could not bring back earlier sessions', error))
  .then(() => engine.start());

if (inTauri()) {
  comeBackWhenNeeded(engine);
  labelTray(useAiview.getState().locale);
  useAiview.subscribe((now, before) => {
    if (now.locale !== before.locale) labelTray(now.locale);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App
      client={localClient(engine)}
      narrator={desk}
      control={control?.desk ?? previewControl}
      app={inTauri() ? nativeApp : previewApp}
    />
  </StrictMode>,
);
