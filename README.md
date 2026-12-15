<div align="center">

<img src="assets/brand/aiview-mark.svg" width="96" height="96" alt="" />

# AIView

**See what your AI agents are actually doing.**

A small desktop app that watches the agents you already use and shows their work in plain language,<br />
with the controls to stop what you would not allow.

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-2b50ff.svg)](LICENSE)
![Platforms](https://img.shields.io/badge/macOS%20·%20Windows%20·%20Linux-17171a.svg)

[Download](../../releases) · [How it works](docs/architecture.md) · [Add an agent](docs/connectors.md) · [Contribute](CONTRIBUTING.md)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshot-dark.png" />
  <img src="docs/assets/screenshot-light.png" alt="AIView showing three agents. One has edited files, run tests, and is waiting for permission to upload changes." width="880" />
</picture>

</div>

<br />

> [!NOTE]
> AIView is early. Watching Claude Code works today; the roadmap below says what comes next and in what order.

## Why

You ask an agent to build something. For the next ten minutes it reads files, runs commands, edits code, maybe pushes to a repository or touches a database. What you get to see is one of these:

- **A wall of terminal output**, written for programmers.
- **The agent's own running commentary**: "Now I'll update the form…". It is pleasant to read, but it is written by the same model you are trying to keep an eye on. It says what the agent intends, or believes, or wants you to believe. It is not a record of what happened.
- **A spinner.**

If you do not program, you approve things you cannot evaluate and hope. If you do program, you skim and hope. Studies of permission prompts show people click "allow" almost every time, because the prompts are constant and unreadable.

AIView is the missing screen. It does not ask the agent what it is doing. It watches what the agent _does_ — the files it opens, the commands it runs, the sites it reads — and says it in words anyone can follow, as it happens.

## What it is, and what it is not

**It is a viewer and a control panel.** You keep using Claude Code, Codex, your terminal, your IDE, or an app like T3 Code or Orca, exactly as before. AIView notices the agents on its own and shows them side by side.

**It is not another place to type prompts.** It does not launch agents, wrap them, or sit between you and them. Close AIView and nothing about your agents changes.

**It is local.** It reads files your agents already write on your computer. It makes no network requests and has no account.

## How it is different

|                                                              | The agent's own progress report | Apps where you run agents | Developer trace viewers | Watching a virtual computer | **AIView** |
| ------------------------------------------------------------ | :-----------------------------: | :-----------------------: | :---------------------: | :-------------------------: | :--------: |
| Shows what was done, not what the model says it did          |                —                |          Partly           |           Yes           |             Yes             |  **Yes**   |
| Makes sense if you do not program                            |            Sometimes            |             —             |            —            |           Partly            |  **Yes**   |
| Works with the agents and apps you already use               |                —                |   You move into theirs    |           Yes           |              —              |  **Yes**   |
| Many agents from different companies in one place            |                —                |           Some            |          Some           |              —              |  **Yes**   |
| Flags risky actions by fixed rules, not by a model's opinion |                —                |             —             |            —            |              —              |  **Yes**   |
| Extra cost while you watch                                   |              None               |           None            |          None           |          Very high          |  **None**  |

A few notes on that table, to be fair:

- Agent apps are good at what they do. AIView is meant to sit beside them, not replace them.
- Trace viewers are the right tool for an engineer debugging latency or cost. They show spans and JSON; AIView shows sentences.
- Streaming a virtual desktop feels like watching, but the model has to read pixels at every step, which is slow and expensive, and what you see is mostly terminal windows.

## What you see

**Each agent, in one sentence.** "Editing the signup form." "Running the tests." "Needs your decision."

**Every action as something you can look at, not a line of log.**

| When the agent…         | You see                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------ |
| Creates or edits a file | The code it wrote, with what changed marked, and a sentence on what that file is for |
| Runs the tests          | Each test turning green or red as the run goes, and why the red ones failed          |
| Searches the web        | A browser view with the results it got and the pages it opened                       |
| Makes a plan            | The checklist, ticking off as it works                                               |
| Runs a command          | What the command printed, folded away unless it failed or you ask                    |

"What that file is for" comes from conventions, not from a model: a `route.ts` under `app/api/newsletter` is "an address of the app: /api/newsletter" no matter which agent wrote it. No extra AI calls, no extra cost.

For what the code actually _does_, what each test checks, and the agent's thinking in your own language, AIView can ask your own AI: Anthropic, OpenAI, Google Gemini, xAI Grok, DeepSeek, or a model running on your machine. It uses the provider's light model, explains only what is on your screen and worth explaining, never explains the same thing twice, and stops at a daily token allowance you set. Your key stays in the system keychain. That part is optional and is described in [docs/narrator.md](docs/narrator.md); the demo shows it with a scripted stand-in.

**The bigger picture, when there is one.** Tabs appear next to the live view only when the session has something to put in them:

| Stage             | Answers                                                 |
| ----------------- | ------------------------------------------------------- |
| Plan              | How far along is it, and what was done under each step? |
| App map           | Which pages, addresses, data and logic did it build?    |
| Research          | Which sources did each answer come from?                |
| Data              | Which tables and fields exist now?                      |
| Automations       | What runs on its own, and when?                         |
| Look, Media, Game | What does it look like, and what was made?              |
| Safety            | What left your computer, cost money or touched secrets? |
| Crew              | Which helpers are working in parallel, and on what?     |

With several agents connected, **All agents** puts every one of them on a single screen. More in [docs/stages.md](docs/stages.md).

**In your language.** English, Portuguese, Spanish, French, German and Chinese.

**A calm history of what it did.** Five files read in a row become "Read 5 files". A failed test run is marked as failed, whatever the agent says about it afterwards.

**Three levels of detail, one switch.**

| Lens          | Shows                                       | For                     |
| ------------- | ------------------------------------------- | ----------------------- |
| **Simple**    | What happened, in plain words               | Everyone                |
| **Detailed**  | Plus the exact files, commands and sites    | People building with AI |
| **Technical** | Plus the raw tool calls, inputs and outputs | Engineers and audits    |

**How risky each action is**, decided by fixed rules on the action itself:

| Level | Meaning                                  | Examples                                                       | What AIView does               |
| ----- | ---------------------------------------- | -------------------------------------------------------------- | ------------------------------ |
| 1     | Stays on your computer and can be undone | Reading, editing project files, running tests                  | Shows it                       |
| 2     | Leaves your computer or costs money      | Uploading code, sending a message, calling a paid service      | Asks you first                 |
| 3     | Hard to undo                             | Deleting data, overwriting history, publishing to the live app | Asks you first, clearly marked |
| 4     | Never allowed                            | Reading passwords and keys, deleting outside the project       | Stops it, no question asked    |

**Moments you can go back to.** Every request you make is a checkpoint. Drag the timeline to see the session as it was.

**When an agent goes in circles.** Repeating the same step with the same result is detected and shown.

## Agents

|                                                                 |  Watch  |     Approve and stop      |
| --------------------------------------------------------------- | :-----: | :-----------------------: |
| Claude Code (and any app that runs it, such as T3 Code or Orca) |   ✅    |            ✅             |
| Codex (CLI, IDE extension and app)                              |   ✅    |            ✅             |
| Gemini CLI                                                      |   ✅    |            ✅             |
| Antigravity (app, IDE and CLI), once connected in settings      |   ✅    |            ✅             |
| Pi                                                              |   ✅    |            ✅             |
| Grok Build (xAI)                                                |   ✅    |          Planned          |
| DeepSeek, and other models run through Claude Code              |   ✅    |            ✅             |
| Any agent that keeps an ACP log                                 |   ✅    | Where the protocol allows |
| OpenCode, AG-UI, OpenTelemetry GenAI, MCP proxy                 | Planned |          Planned          |

AIView only offers a control when the agent can honour it. If it can watch an agent but not stop it, it says so.

Missing one? [Ask for it](../../issues/new/choose) or [write the connector](docs/connectors.md): it is usually one file.

## Install

Installers for macOS, Windows and Linux are on the [Releases](../../releases) page. They are not signed yet, so Windows and macOS ask you to confirm before opening the app.

AIView keeps watching after you close its window: it stays in the tray, comes back when an agent is waiting for you, and can start with your computer if you switch that on in settings. To stop it, choose Quit from its tray icon.

To run it from source today you need Node 22+, pnpm 10+ and Rust. On Linux, also the [Tauri system packages](https://tauri.app/start/prerequisites/).

```sh
git clone <this repository> aiview && cd aiview
pnpm install
pnpm dev          # the desktop app
pnpm dev:web      # or just the interface in a browser, with demo agents
```

Prefer to stay in your editor? [`apps/vscode`](apps/vscode) shows the same interface in a VS Code panel.

Start Claude Code, Codex, Gemini CLI or Grok Build anywhere on your computer and it appears in AIView. To see the built-in demo agents instead, open `http://127.0.0.1:1420/?demo` after `pnpm dev:web`.

## How it works

```mermaid
flowchart LR
  A[Your agents<br/>Claude Code, Codex, …] -- files, hooks, protocols --> C[Connectors]
  C -- events --> E[Engine]
  E -- beats, risk, checkpoints --> U[Interface]
  U -. allow, stop, steer .-> C
```

- **Connectors** observe one kind of agent and report what it does in a small shared vocabulary.
- **The engine** turns those events into something a person can follow. It uses fixed rules, not a language model, so it is instant, free, and cannot be talked into anything.
- **The interface** is the same in the desktop app and in the VS Code extension.

The desktop app is a thin Rust shell (Tauri): a few megabytes, light on memory, comfortable to leave open all day. More in [docs/architecture.md](docs/architecture.md).

| Package                                                           |                                    |
| ----------------------------------------------------------------- | ---------------------------------- |
| [`@aiview/protocol`](packages/protocol)                           | The event contract                 |
| [`@aiview/engine`](packages/engine)                               | Events in, human-readable view out |
| [`@aiview/connector-claude-code`](packages/connector-claude-code) | Claude Code                        |
| [`@aiview/connector-codex`](packages/connector-codex)             | Codex                              |
| [`@aiview/connector-gemini`](packages/connector-gemini)           | Gemini CLI                         |
| [`@aiview/connector-antigravity`](packages/connector-antigravity) | Antigravity, through its hooks     |
| [`@aiview/connector-pi`](packages/connector-pi)                   | Pi                                 |
| [`@aiview/connector-acp`](packages/connector-acp)                 | ACP, and Grok Build through it     |
| [`@aiview/narrator`](packages/narrator)                           | Plain-word explanations, cheaply   |
| [`@aiview/ui`](packages/ui)                                       | The interface                      |
| [`apps/desktop`](apps/desktop)                                    | The desktop app                    |
| [`apps/vscode`](apps/vscode)                                      | The VS Code extension              |

## Roadmap

- [x] **Foundation.** Event contract, engine, the three lenses, light and dark, English and Portuguese, desktop app.
- [x] **Engine.** Sessions that survive a restart, every action as a scene, explanations in plain words from your own AI or a local model.
- [x] **Control.** Pause, allow and deny from AIView, graded by risk, through the hooks of Claude Code, Codex, Gemini CLI and Antigravity and an extension for Pi. See [docs/control.md](docs/control.md). Editing an action before allowing it comes later.
- [x] **Connectors.** Codex, Gemini CLI, Antigravity, Pi, Grok Build and ACP logs, next to Claude Code. See [docs/connectors.md](docs/connectors.md). Still to come: OpenCode, AG-UI, OpenTelemetry, an MCP proxy.
- [x] **Stages.** Ten views that appear on their own (plan, app map, research, data, automations, look, media, game, safety, crew) and a control room for many agents. See [docs/stages.md](docs/stages.md).
- [x] **Everywhere.** Six languages, and a VS Code extension on the same engine and interface.
- [ ] **Launch.** First tagged release with installers, then signed installers, auto-update, website, approvals for agents other than Claude Code, plugin gallery.

## Contributing

The most useful thing you can do is tell us when something in AIView did not make sense to you. That is a bug, and there is an [issue form](../../issues/new/choose) for it. For code, see [CONTRIBUTING.md](CONTRIBUTING.md).

Security reports: [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). The AIView name and logo are covered separately; see [TRADEMARKS.md](TRADEMARKS.md).
