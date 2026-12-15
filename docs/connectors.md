# Connectors

## What ships

| Agent                    | Package                    | How it is watched                                                     | Control                                        |
| ------------------------ | -------------------------- | --------------------------------------------------------------------- | ---------------------------------------------- |
| Claude Code              | `connector-claude-code`    | Transcripts under `~/.claude/projects` (or `CLAUDE_CONFIG_DIR`)       | Pause, allow, deny, through hooks              |
| Codex                    | `connector-codex`          | Rollouts under `~/.codex/sessions` (or `CODEX_HOME`)                  | Pause, allow, deny, through hooks              |
| Gemini CLI               | `connector-gemini`         | Session files under `~/.gemini/tmp/<project>/chats`                   | Pause, deny, ask first, through hooks          |
| Pi                       | `connector-pi`             | Session files under `~/.pi/agent/sessions` (or `PI_CODING_AGENT_DIR`) | Pause, deny, ask first, through an extension   |
| Antigravity              | `connector-antigravity`    | Its hooks, once connected in settings. It keeps no readable record    | Pause, deny, ask first, through the same hooks |
| Grok Build               | `connector-acp`            | ACP update logs under `~/.grok/sessions`                              | Watch only                                     |
| Anything with an ACP log | `connector-acp` (`acpLog`) | JSON-RPC or bare `session/update` lines                               | Watch only                                     |

**DeepSeek, and other models with an Anthropic-compatible endpoint,** are usually run through Claude Code pointed at that endpoint. Claude Code writes the same transcripts whichever model answers, so those sessions appear through the Claude Code connector, control included, and the model's own name is shown.

**Apps that run these agents** (T3 Code, Orca and the like) need nothing of their own: the agent underneath keeps its records in the same place.

Notes on each:

- **Pi** keeps a session as a tree: going back and trying again adds a branch. AIView shows it in the order it was written. An `edit` with several replacements becomes one step per replacement.
- **Antigravity** stores conversations in a database of unnamed binary fields, so AIView does not read them. Its hooks report the prompt, each tool before and after it runs, and the end of a turn; what the agent says and thinks in between is not in the hooks and is not shown. Nothing appears until the person connects it in settings.
- **Codex** says most things twice in a rollout: what was sent to the model and what was shown to the person. Prompts, replies and thoughts are taken from what was shown, tool calls from what was sent. A patch that touches three files becomes three steps.
- **Gemini CLI** rewrites one JSON file per session instead of appending to a log. The file is read again in full when it changes and only what is new is reported. The folder a session runs in is not in the file, so those sessions are titled by their first request.
- **Grok Build** records ACP updates, so it shares its parser with every other ACP agent. `AcpLog` also follows live JSON-RPC traffic, permission questions and answers included, which is what an editor-side bridge will use.

How sure this is: the Claude Code connector was checked against real sessions. The Codex, Gemini and Grok parsers were written from each format's published description and from open-source readers of it, and are tested against fixtures built the same way, not yet against recordings from every version in the wild. Each one skips what it does not recognise. If a session looks wrong, a few lines of the file in an issue is all that is needed to fix it.

## Writing a connector

A connector watches one kind of agent and reports what it does. Most are a parser of a few dozen lines.

## The contract

```ts
import type { Connector } from '@aiview/engine';
import { NO_CAPABILITIES } from '@aiview/protocol';

export function myAgent(): Connector {
  let stop = () => {};
  return {
    id: 'my-agent', // lowercase, stable; namespaces session ids
    name: 'My Agent',
    capabilities: NO_CAPABILITIES, // read-only until you can honour commands
    start({ emit, log }) {
      stop = followMyAgent((line) => {
        emit({
          type: 'tool.started',
          sessionId: line.session,
          ts: line.time,
          callId: line.id,
          name: line.tool, // the agent's own name for the tool
          kind: 'execute', // AIView's vocabulary
          input: { command: line.cmd },
        });
      });
    },
    stop: () => stop(),
  };
}
```

That is enough for AIView to show "Running the tests", grade its risk, and place it on the timeline.

## Rules

1. **Emit what happened.** Tool calls and their results. Send the model's text as `message` or `reasoning`; never use it to decide what a tool did.
2. **Map tool names to kinds.** `read`, `search`, `edit`, `write`, `delete`, `execute`, `web_fetch`, `web_search`, `plan`, `delegate`, `ask`, `mcp`, `other`. When unsure, `other` still shows up, honestly labelled.
3. **Keep common input names** where you can: `file_path` or `path`, `command`, `pattern` or `query`, `url`. The engine reads these to describe and grade the action.
4. **Do not wrap the agent.** Read its logs, its JSON output, its hooks, or a protocol it speaks.
5. **Declare capabilities truthfully.** Only set `approve`, `pause` and the rest when your `command()` really does it.
6. **Separate parsing from I/O**, and test the parser against a recorded fixture. Skip what you do not recognise instead of failing.

## Turns and approvals

- Emit `turn.started` with the person's prompt and `turn.ended` when the agent stops. Each turn becomes a checkpoint.
- If the agent pauses for permission, emit `approval.requested` (with the same `callId` the tool will use) and later `approval.resolved`. AIView joins them with the tool call into one step.

## Try it

`packages/connector-claude-code` is the reference: `transcript.ts` is the parser, `connector.ts` wires it to a source of lines, `test/` has the fixture. `packages/connector-codex` is the smallest complete one. For an agent that rewrites a file instead of appending to it, see `packages/connector-gemini`.
