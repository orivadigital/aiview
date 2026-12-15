// AIView (https://github.com/orivadigital/aiview) put this file here when you
// turned on control for Pi in AIView's settings. Before Pi runs a tool it asks
// the AIView app on this computer, which can stop what must never happen, ask
// you first before what is hard to undo, and hold Pi while you have it paused.
// With AIView closed nothing answers and Pi carries on exactly as before.
// Turn it off in AIView's settings, or delete this file.
// Plain JavaScript on purpose: Pi's own types are not needed to run it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const AIVIEW = __AIVIEW_DIR__;

export default function (pi) {
  pi.on('tool_call', async (event, ctx) => {
    try {
      const port = readFileSync(join(AIVIEW, 'hook-port'), 'utf8').trim();
      const token = readFileSync(join(AIVIEW, 'hook-token'), 'utf8').trim();
      const reply = await fetch(`http://127.0.0.1:${port}/aiview/hook/pi`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'tool_call',
          sessionId: ctx.sessionManager?.getSessionId?.(),
          sessionFile: ctx.sessionManager?.getSessionFile?.(),
          cwd: ctx.cwd,
          toolName: event.toolName,
          toolCallId: event.toolCallId,
          input: event.input,
        }),
        signal: ctx.signal,
      });
      if (!reply.ok) return;
      const text = await reply.text();
      if (!text.trim()) return;
      const answer = JSON.parse(text);
      if (answer.block)
        return { block: true, reason: String(answer.reason ?? 'Stopped in AIView.') };
    } catch {
      // AIView is closed or did not answer: no opinion.
    }
  });
}
