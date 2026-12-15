# Architecture

AIView has one job: take what an agent does and make it followable by someone who is not a programmer, without getting in the agent's way. Everything below follows from that.

```
 agent ──▶ connector ──▶ engine ──▶ interface
              ▲                         │
              └──────── commands ◀──────┘
```

## Principles

1. **Observe at the boundary.** Beats are built from things that happened (a tool was called with these arguments, it returned this), never from the model's description of itself. An agent that says "all tests pass" after a failing test run is shown as having failed tests.
2. **Deterministic first.** Translation and risk grading are plain rules. They cost nothing, add no latency, work offline, and cannot be persuaded. A small language model may later summarize the minority of things rules cannot, but it will never decide what needs approval.
3. **The view is a pure function of the log.** Each session is an append-only list of events. The same events always fold into the same view. Checkpoints, scrubbing the timeline, replay and tests all fall out of this for free.
4. **Do not wrap.** AIView never launches an agent and is never on the path between a person and their agent. If AIView crashes, the agent does not notice.
5. **Say only what is true about control.** Each connector declares what it can do to a running agent. The interface offers exactly that.

## Events (`@aiview/protocol`)

A connector emits a small set of events, validated with Zod:

`session.started` · `session.ended` · `session.paused` · `turn.started` · `turn.ended` · `message` · `reasoning` · `tool.started` · `tool.progress` · `tool.finished` · `approval.requested` · `approval.resolved` · `subagent.started` · `subagent.ended` · `usage` · `notice`

A tool call carries the agent's own tool name and a **kind** from a fixed vocabulary (`read`, `search`, `edit`, `write`, `delete`, `execute`, `web_fetch`, `web_search`, `plan`, `delegate`, `ask`, `mcp`, `other`). The kind is what lets the rest of the system ignore which agent it is talking to.

The vocabulary is intentionally close to AG-UI and to the OpenTelemetry GenAI conventions, so connectors for those are thin mappings.

## Engine (`@aiview/engine`)

Pure TypeScript with no I/O, so it runs unchanged in the desktop window, in an IDE extension host, in a worker, or in a test.

**Ingest.** Events are validated (invalid ones are dropped and logged, never thrown), given a sequence number, and appended to their session's log.

**Describe** (`describe.ts`). A tool call becomes a _phrase_: a key plus parameters, such as `edit.file { file: "form.tsx" }`. Shell commands are recognized by pattern: `pnpm test` is "running the tests", `git push` is "uploading the changes to the shared repository". Unknown commands are simply "a command", with the text available in the Detailed lens. Phrases are keys, not sentences, so they render in any language and in the right tense ("Editing…" while running, "Edited…" after).

**Grade** (`risk.ts`). Every action gets a level from 1 to 4 and a list of reason codes, from its shape alone: what kind of tool, which path, which command. See the README for the levels.

**Fold** (`session.ts`). Events fold into **beats**: one thing the agent did, as a person would count it. Consecutive reads merge into one beat. A tool's start and finish are one beat that changes state. An approval and the action it allowed are one beat. The fold also tracks:

- **status**: working, needs you, going in circles, waiting, ended;
- **now**: the one sentence shown at the top;
- **depth**: how much effort a turn took, judged from actions, not from how much the model wrote;
- **checkpoints**: one per request the person made;
- **loops**: the same action with the same result four times in a row.

Beats are replaced, never mutated, so the interface can compare them by reference.

**Stage** (`scene.ts`, `role.ts`, `tests-output.ts`). A beat may carry a **scene**: what the action looks like. The engine builds it from the tool call and its output, so every agent gets the same visuals and no connector needs to know scenes exist.

| Scene      | Built from                                              | Shows                                                       |
| ---------- | ------------------------------------------------------- | ----------------------------------------------------------- |
| `code`     | a write, edit, read or delete and its input             | the lines, what changed, and the file's role in plain words |
| `tests`    | a command recognized as a test run, and what it printed | each test passing or failing, totals, why failures failed   |
| `browser`  | a web search or a page fetch                            | the results found, or the title and start of the page       |
| `terminal` | any other command                                       | the last lines printed                                      |
| `plan`     | the agent's to-do tool                                  | the steps and their state                                   |
| `find`     | a search inside the project                             | where it matched                                            |

A file's role comes from conventions (where it lives, what it is called, which HTTP methods it exports), never from a model. Test output is read by shape; Vitest, Jest, pytest, Cargo and Go are covered by tests, and anything ending in "N passed, M failed" still gets its totals.

Scenes move while the action runs. Connectors whose agent streams output emit `tool.progress` with each new piece, and the scene is rebuilt from what has arrived so far; connectors that only learn the output at the end skip it and the scene fills in at once.

**Publish.** Listeners are told about changes at most ~30 times a second regardless of how fast events arrive, and receive only the beats that changed.

**Lenses** are not three pipelines. A beat carries everything (phrase, scene, facts, raw payload) and the interface chooses how much to show.

## Sessions between runs

The engine keeps each session's log through a `SessionStore` it is given: `append(sessionId, events)` and `reset(sessionId)`. The desktop app's store is one file per session in the app's data folder, one event per line. At start the 40 most recent sessions come back (`engine.restore`), shown at rest: nothing running, nothing waiting for an answer. Sessions untouched for 30 days are forgotten.

Many agents keep their own records, and a connector may read them again from the top after a restart. It says so with `fresh: true` on `session.started`, and the engine replaces what it remembered with what is read, so nothing is shown twice.

## Connectors

A connector implements one small interface (`Connector` in `@aiview/engine`): `start`, `stop`, a `capabilities` declaration, and optionally `command`. See [connectors.md](connectors.md).

The Claude Code connector reads the transcripts Claude Code already writes under `~/.claude/projects`. That needs no configuration, cannot break the agent, and works for every harness that runs Claude Code underneath. Approvals and pausing come through Claude Code's hooks, as a separate bridge the person switches on. See [control.md](control.md).

Parsing is split from I/O on purpose: the parser is a pure function from a line of text to events, tested against recorded fixtures. Formats owned by vendors change; when they do, a fixture fails in CI instead of a user seeing a blank screen.

## Desktop app (`apps/desktop`)

A Tauri shell. The Rust side does only what a web page cannot: follow files on disk (`tail.rs`, by polling sizes, which behaves the same on every OS) and hand new lines to the window as events. All meaning is added in TypeScript.

Why this split: the VS Code extension (`apps/vscode`) reuses the engine, the connectors' parsers and the interface as they are, and swaps the Rust file-follower for a small Node one in the extension host. It watches only: no narrator keys and no control there yet.

Security posture: the window has a strict Content Security Policy and no remote content; the only capability granted to it is listening for events and dragging the window; agent output is always rendered as text.

## Interface (`@aiview/ui`)

React, one stylesheet, no component library. State is one Zustand store fed by an `AiviewClient`, an interface with three methods (`subscribe`, `view`, `command`). Today the client talks to an engine in the same window; the same interface can cross a process boundary.

Design rules: spacing instead of borders, one accent colour, colour only when something needs attention, motion only to explain a change, and every animation disabled under `prefers-reduced-motion`.

## What is not built yet

Persistence across restarts, more connectors, domain-specific stages, and the optional local model. The roadmap in the README gives the order.
