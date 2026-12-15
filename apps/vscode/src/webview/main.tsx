import '@fontsource-variable/inter';
import '@aiview/ui/styles.css';
import { grokBuild } from '@aiview/connector-acp';
import { claudeCode } from '@aiview/connector-claude-code';
import { codex } from '@aiview/connector-codex';
import { gemini } from '@aiview/connector-gemini';
import { pi } from '@aiview/connector-pi';
import {
  Engine,
  type FileFeed,
  type FileSnapshot,
  type LineBatch,
  type LineFeed,
  localeFor,
} from '@aiview/engine';
import { App, localClient, setLinkOpener, useAiview } from '@aiview/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };
const editor = acquireVsCodeApi();

type Found =
  | ({ type: 'lines'; connector: string } & LineBatch)
  | ({ type: 'files'; connector: string } & FileSnapshot);

/** What the editor's side found in one agent's files, as a feed a connector reads. */
function feed<T extends Found['type']>(type: T, connector: string) {
  return {
    subscribe(listener: (found: Extract<Found, { type: T }>) => void) {
      const hear = (event: MessageEvent<Found>) => {
        if (event.data?.type === type && event.data.connector === connector)
          listener(event.data as Extract<Found, { type: T }>);
      };
      window.addEventListener('message', hear);
      return () => window.removeEventListener('message', hear);
    },
  };
}

const engine = new Engine();
engine.use(claudeCode(feed('lines', 'claude-code') as LineFeed));
engine.use(codex(feed('lines', 'codex') as LineFeed));
engine.use(pi(feed('lines', 'pi') as LineFeed));
engine.use(grokBuild(feed('lines', 'grok') as LineFeed));
engine.use(gemini(feed('files', 'gemini') as FileFeed));

// A panel is not a browser: the editor opens links in the person's own.
setLinkOpener((url) => editor.postMessage({ type: 'open', url }));

// Look like the editor does, and follow it when its theme changes.
const state = useAiview.getState();
const followTheme = () =>
  useAiview
    .getState()
    .setTheme(document.body.classList.contains('vscode-light') ? 'light' : 'dark');
followTheme();
new MutationObserver(followTheme).observe(document.body, { attributeFilter: ['class'] });
if (!localStorage.getItem('aiview.locale'))
  state.setLocale(localeFor(document.documentElement.lang || navigator.language));

void engine.start().then(() => editor.postMessage({ type: 'ready' }));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App client={localClient(engine)} />
  </StrictMode>,
);
