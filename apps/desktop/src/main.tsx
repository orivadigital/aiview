import '@fontsource-variable/inter';
import '@aiview/ui/styles.css';
import { claudeCode } from '@aiview/connector-claude-code';
import { DemoConnector, demoNarrator, Engine } from '@aiview/engine';
import { App, localClient, setLinkOpener, useAiview } from '@aiview/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { narratorDesk, nativeKeys } from './narrator';
import { inTauri, nativeLines } from './native';
import { previewKeys } from './preview';

const params = new URLSearchParams(location.search);
const engine = new Engine({
  log: (level, message, detail) => console[level](message, detail ?? ''),
});

if (inTauri()) {
  // The app window is not a browser. Until links are handed to the system one, show them as text.
  setLinkOpener(undefined);
  // Real agents: the Rust side follows their transcripts and hands us the lines.
  engine.use(claudeCode(nativeLines('claude-code')));
}
// With nothing connected yet, or when asked, show the scripted agents.
if (!inTauri() || params.has('demo')) {
  engine.use(new DemoConnector({ speed: Number(params.get('speed')) || 1 }));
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
if (lang === 'en' || lang === 'pt-BR') preset.setLocale(lang);

void engine.start();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App client={localClient(engine)} narrator={desk} />
  </StrictMode>,
);
