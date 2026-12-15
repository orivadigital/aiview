# @aiview/connector-antigravity

Shows Google Antigravity (the app, the IDE and the `agy` CLI) in [AIView](../../README.md).

Antigravity keeps its conversations in a format it does not publish, so this connector does not read files. It listens to Antigravity's own [hooks](https://antigravity.google/docs/hooks) instead: once the person has let AIView add itself to `~/.gemini/config/hooks.json`, every tool Antigravity is about to run, every result and every end of a turn is reported, and AIView can stop what must never happen, ask first before what is hard to undo, and pause.

```ts
import { Engine } from '@aiview/engine';
import { antigravity } from '@aiview/connector-antigravity';

const engine = new Engine();
engine.use(antigravity(hooks)); // `hooks` is a `HookFeed`: whatever delivers the hook calls
await engine.start();
```

What hooks do not carry, AIView cannot show: the agent's own words and thoughts between tools. See [docs/control.md](../../docs/control.md).
