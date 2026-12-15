import { useEffect } from 'react';
import type { AiviewClient } from './client';
import { Sidebar } from './Sidebar';
import { Stage } from './Stage';
import { connect, useAiview } from './store';

/** The whole interface. A shell (desktop app, IDE panel) only has to provide a client. */
export function App({ client }: { client: AiviewClient }) {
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
      <Sidebar />
      <Stage client={client} />
    </div>
  );
}
