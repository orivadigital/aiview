import type { HookCall, HookFeed } from '@aiview/connector-claude-code';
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

/**
 * Hook calls for one agent, as received by the native listener, plus the
 * screen that connects and disconnects it.
 */
export function nativeControl(agent: string, name: string): { hooks: HookFeed; desk: ControlDesk } {
  let connected = false;
  const status = async (): Promise<ControlStatus> => {
    const now = await invoke<ControlStatus>('control_status', { agent });
    connected = now.connected;
    return now;
  };
  // Known before the first session appears, so its controls are right from the start.
  void status().catch(() => {});

  const hooks: HookFeed = {
    connected: () => connected,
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
        connected = true;
        listener(call);
      });
      return async () => (await stop)();
    },
  };

  const desk: ControlDesk = {
    agents: [{ id: agent, name }],
    status,
    async connect(_agent, on) {
      await invoke('control_connect', { agent, on });
      await status();
    },
    askBeforeRisky,
    setAskBeforeRisky: (on) => localStorage.setItem(ASK, on ? 'on' : 'off'),
  };
  return { hooks, desk };
}

/** The control screen in a plain browser: it can be looked at, and says it needs the app. */
export const previewControl: ControlDesk = {
  agents: [{ id: 'claude-code', name: 'Claude Code' }],
  status: async () => ({ available: false, connected: false, settings: '~/.claude/settings.json' }),
  connect: async () => {},
  askBeforeRisky,
  setAskBeforeRisky: (on) => localStorage.setItem(ASK, on ? 'on' : 'off'),
};
