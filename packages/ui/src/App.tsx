import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AiviewClient } from './client';
import type { AppDesk, ControlDesk, NarratorDesk } from './desk';
import { Settings } from './Settings';
import { Sidebar } from './Sidebar';
import { Stage } from './Stage';
import { connect, useAiview } from './store';

/** The whole interface. A shell (desktop app, IDE panel) only has to provide a client. */
export function App({
  client,
  narrator,
  control,
  app,
}: {
  client: AiviewClient;
  narrator?: NarratorDesk;
  control?: ControlDesk;
  app?: AppDesk;
}) {
  const [settings, setSettings] = useState(false);
  // Who explains can change while the app is open; the stage starts over with the new narrator.
  const explains = useSyncExternalStore(
    narrator?.subscribe ?? never,
    () => client.narrate !== undefined,
  );
  const theme = useAiview((s) => s.theme);
  const locale = useAiview((s) => s.locale);

  useEffect(() => connect(client), [client]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
    root.lang = locale;
  }, [theme, locale]);

  return (
    <div className="av-app">
      <Sidebar
        onSettings={narrator || control || app ? () => setSettings(true) : undefined}
        trouble={narrator}
      />
      <Stage key={String(explains)} client={client} />
      {settings && (
        <Settings
          narrator={narrator}
          control={control}
          app={app}
          locale={locale}
          onClose={() => setSettings(false)}
        />
      )}
    </div>
  );
}

const never = () => () => {};
