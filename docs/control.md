# Control

AIView always watches. Control is the opt-in step beyond that: pausing an agent, answering its permission questions from AIView, and stopping what should never happen.

## What control does

Every action is graded by plain rules before anything else looks at it. The grade decides what happens:

| Grade                   | Examples                                                        | What AIView does                                                                 |
| ----------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1. Everyday             | reading, editing files in the project, running tests            | Nothing. The agent is never interrupted.                                         |
| 2. Leaves this computer | installing packages, calling services, pushing code             | When the agent itself asks for permission, the person answers in AIView.         |
| 3. Hard to undo         | deleting, writing outside the project, publishing, moving money | AIView asks the person first, even where the agent would not have asked.         |
| 4. Not allowed          | reading secrets, wiping disks, piping the internet into a shell | Stopped before it happens. The agent is told why and told not to work around it. |

The "ask first" rule for grade 3 can be switched off in Settings; then those actions follow grade 2.

**Pause** holds the agent still: it finishes the step it is on, and every next step waits until the person presses Resume.

Two things control never does. It never allows on its own: the only actions AIView approves are the ones a person just approved by hand. And it never becomes a point of failure: with AIView closed, the agent behaves exactly as if AIView were not installed.

## How it works for Claude Code

Claude Code offers [hooks](https://code.claude.com/docs/en/hooks): it can call a local address before it runs a tool (`PreToolUse`) and when it is about to ask for permission (`PermissionRequest`), and act on the answer.

1. The desktop app listens on `127.0.0.1` only (port 47615, or the next free one).
2. When the person switches on "Let AIView control Claude Code", AIView adds one entry per event to `~/.claude/settings.json`: an HTTP hook pointing at that address, with a secret only AIView and that file know. Everything else in the file is left as it was, in the same order, and a copy of the file from before the first change is kept beside it as `settings.json.before-aiview`. Switching off removes exactly that entry.
3. Each call goes to the window, where the same rules that grade the stage decide: no opinion (an empty answer, so Claude Code carries on with its own rules), deny with a reason, or hold the call and put a decision card in front of the person.
4. A question nobody answers within nine minutes goes back to Claude Code's own prompt, just before Claude Code's ten-minute limit for a hook.

If the person answers in the terminal instead, the card in AIView clears itself as soon as the action starts.

### What protects the listener

- It only accepts connections from this computer.
- Every call must carry the secret. It is generated once, stored readable only by the person's account, and written only into Claude Code's settings.
- Calls that say they come from a web page (an `Origin` header) are refused, so a site open in a browser cannot pose as Claude Code.
- A call that is refused, malformed or unanswered is "no opinion", never "allow".

## Codex and Gemini CLI

Both offer a hook before a tool runs, but only as a command to run, not as an address to call. Their entry therefore runs AIView's own program as a go-between: `aiview --aiview-hook <agent> <folder>` reads the call on standard input, passes it to the listener with the secret, and prints the answer. With AIView closed it prints nothing, which both agents read as "no opinion".

| Agent      | File changed              | Moments                           | What AIView can answer                       |
| ---------- | ------------------------- | --------------------------------- | -------------------------------------------- |
| Codex      | `~/.codex/hooks.json`     | `PreToolUse`, `PermissionRequest` | allow, deny (the format Claude Code defined) |
| Gemini CLI | `~/.gemini/settings.json` | `BeforeTool`                      | allow, deny with a reason                    |

- Codex skips a new hook until the person trusts it: type `/hooks` in Codex once after connecting. The settings screen says so.
- Codex does not call hooks for its hosted web search, so that is watched but cannot be stopped.
- Gemini CLI has no separate "about to ask the person" moment. AIView stops what is never allowed and asks first before what is hard to undo; Gemini CLI's own confirmations still appear in Gemini CLI.

## Other agents

A connector gains control by handing a `HookDialect` to the engine's `HookControl`: how a call from that agent reads, and how allow and deny are spelled for it. The decision card, the Pause button and the grades are shared. Antigravity, OpenCode and Pi each offer a point to step in before a tool runs (hooks for the first, a plugin file for the other two); they need a connector that reads their sessions first. See [connectors.md](connectors.md).

## What has been checked

The decision logic is covered by tests that drive it through the engine. The listener and the settings edit are covered by Rust tests, and the whole path was exercised on Linux by calling the running app the way Claude Code does. It has not yet been exercised against a live Claude Code session.

For Codex and Gemini CLI the same holds: the dialects, the settings edit and the go-between are covered by tests (the go-between against a real local listener), written from each agent's published hook reference in December 2026. Neither has been driven by the live agent yet, and the command line of the go-between has not been tried under the shell Codex uses on Windows.
