# Writing a connector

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

`packages/connector-claude-code` is the reference: `transcript.ts` is the parser, `connector.ts` wires it to a source of lines, `test/` has the fixture.
