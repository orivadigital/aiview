import type { HookCall, HookFeed } from '@aiview/engine';
import type { ControlDesk, ControlStatus } from '@aiview/ui';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

interface NativeCall {
  id: number;
  agent: string;
  body: string;
}

const ASK = 'aiview.control.askBeforeRisky';

/** Whether the person wants to be asked before anything hard to undo. On unless they said otherwise. */
export const askBeforeRisky = () => localStorage.getItem(ASK) !== 'off';

/** The agents whose hooks AIView can add itself to. */
export const CONTROLLED = [
  { id: 'claude-code', name: 'Claude Code' },
  { id: 'codex', name: 'Codex' },
  { id: 'gemini', name: 'Gemini CLI' },
  { id: 'antigravity', name: 'Antigravity' },
  { id: 'pi', name: 'Pi' },
];

/**
 * Hook calls as received by the native listener, agent by agent, plus the
 * screen that connects and disconnects each one.
 */
export function nativeControl(agents = CONTROLLED): {
  hooks(agent: string): HookFeed;
  desk: ControlDesk;
} {
  const connected = new Set<string>();
  const status = async (agent: string): Promise<ControlStatus> => {
    const now = await invoke<ControlStatus>('control_status', { agent });
    if (now.connected) connected.add(agent);
    else connected.delete(agent);
    return now;
  };
  // Known before the first session appears, so its controls are right from the start.
  for (const agent of agents) void status(agent.id).catch(() => {});

  const hooks = (agent: string): HookFeed => ({
    connected: () => connected.has(agent),
    subscribe(listener) {
      const stop = listen<NativeCall>('aiview://hook', ({ payload }) => {
        if (payload.agent !== agent) return;
        let body: unknown;
        try {
          body = JSON.parse(payload.body);
        } catch {
          body = undefined;
        }
        const call: HookCall = {
          body,
          reply: (output) =>
            void invoke('hook_reply', {
              id: payload.id,
              body: output ? JSON.stringify(output) : null,
            }),
        };
        // A call arriving proves the agent is connected, whatever the last check said.
        connected.add(agent);
        listener(call);
      });
      return async () => (await stop)();
    },
  });

  const desk: ControlDesk = {
    agents,
    status,
    async connect(agent, on) {
      await invoke('control_connect', { agent, on });
      await status(agent);
    },
    askBeforeRisky,
    setAskBeforeRisky: (on) => localStorage.setItem(ASK, on ? 'on' : 'off'),
  };
  return { hooks, desk };
}

/** The control screen in a plain browser: it can be looked at, and says it needs the app. */
export const previewControl: ControlDesk = {
  agents: CONTROLLED,
  status: async (agent) => ({
    available: false,
    connected: false,
    settings: {
      'claude-code': '~/.claude/settings.json',
      codex: '~/.codex/hooks.json',
      gemini: '~/.gemini/settings.json',
      antigravity: '~/.gemini/config/hooks.json',
      pi: '~/.pi/agent/extensions/aiview.ts',
    }[agent] as string,
  }),
  connect: async () => {},
  askBeforeRisky,
  setAskBeforeRisky: (on) => localStorage.setItem(ASK, on ? 'on' : 'off'),
};
