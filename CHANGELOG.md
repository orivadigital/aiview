# Changelog

All notable changes to AIView are written here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Pi: sessions are read from `~/.pi/agent/sessions`, and an extension AIView adds on request lets
  it pause Pi, stop what is never allowed and ask first before what is hard to undo.
- Antigravity (app, IDE and CLI): seen and controlled through its hooks, once connected in
  settings.
- AIView keeps running with its window closed. An icon in the tray brings it back, it comes back
  on its own when an agent is waiting for an answer, and it can start with the computer (off
  until switched on in settings). Opening it twice shows the copy already running.

## [0.1.1] - 2026-12-15

### Added

- Control for Codex and Gemini CLI through their hooks: pause, stop what is never allowed, ask
  first before what is hard to undo, and (Codex) answer its permission questions from AIView.

- A live view, now the first thing a session shows: the action of the moment, large, replaced by
  the next as the agent moves on, beside the stage it adds to (the research while it searches, the
  app map while it writes code, the tables while it works on data). Everything that went by is one
  click away under History.
- Explanations through an app the person is already signed in to (Claude Code, Codex, Gemini CLI,
  Antigravity): no API key. It is the first choice in settings when one of them is installed.
- The Windows installer in the app's six languages, with a language choice at the start.

### Changed

- What an agent writes is shown as formatted Markdown: headings, lists, tables, code and links.
- Explanations with an API key remain, as the second choice.

## [0.1.0] - 2026-12-15

The first version. A pre-release: the installers are not signed yet.

### Added

- Desktop app for macOS, Windows and Linux (Tauri), bound to this computer only.
- Every agent action as a scene: code with what changed, tests turning green or red with the reason
  for each failure, a browser view of searches and of what was read inside pages, plans, commands,
  and the agent's thinking.
- Three lenses (Simple, Detailed, Technical), light and dark.
- Explanations in plain words from the person's own AI (Anthropic, OpenAI, Google, xAI, DeepSeek or a
  local model): light model by default, a stronger one only on request, a daily token allowance, keys
  in the system keychain.
- Control for Claude Code through its hooks: pause, allow and deny, graded by risk on four levels.
- Sessions remembered between runs.
- Connectors: Claude Code, Codex, Gemini CLI, Grok Build, and any ACP log.
- Ten stages that appear on their own (plan, app map, research, data, automations, look, media,
  game, safety, crew) and a control room for all agents at once.
- Six languages: English, Portuguese, Spanish, French, German and Chinese.
- VS Code extension showing the same interface in an editor panel (watch only).
- Web links in a scene open in the person's own browser.

### Not yet

- Installers are not signed, and there is no auto-update.
- Codex, Gemini CLI and Grok Build are watch-only, and their parsers are tested against samples
  written from the published formats, not against recordings of real sessions.
