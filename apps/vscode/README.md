# AIView for VS Code

The same AIView, in a panel beside your code. It works in VS Code and in editors built on it (Cursor, Windsurf, VSCodium).

Run **AIView: Open** from the command palette. Any Claude Code, Codex, Gemini CLI or Grok Build session on this computer appears on its own, whether it was started in the editor's terminal or anywhere else.

## What it does and does not do

- It watches. The extension reads the files each agent already writes and sends nothing anywhere.
- It follows the editor's light or dark theme.
- Pausing an agent, answering its permission questions and explanations from your own AI are in the desktop app for now. They need the system keychain and a local listener, which the desktop app provides.

## Build it

```sh
pnpm install
pnpm --filter aiview-vscode build
```

Then open `apps/vscode` in VS Code and press F5, or package it with `npx @vscode/vsce package --no-dependencies`.

## How it is put together

`src/extension.ts` runs in the editor's process: it follows the files (`src/host/watch.ts`) and posts what it finds to the panel. `src/webview/main.tsx` is the panel: the engine, the connectors' parsers and the interface, exactly the ones the desktop app uses.
