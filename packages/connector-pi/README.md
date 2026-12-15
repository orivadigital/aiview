# @aiview/connector-pi

Watches [Pi](https://pi.dev) for [AIView](../../README.md) by reading the session files the agent already keeps under `~/.pi/agent/sessions`. Watching installs nothing into the agent.

```ts
import { Engine } from '@aiview/engine';
import { pi } from '@aiview/connector-pi';

const engine = new Engine();
engine.use(pi(feed)); // `feed` is a `LineFeed`: whatever delivers the agent's files
await engine.start();
```

Pi asks no permission questions of its own. With a `HookFeed` as second argument, and once the person has let AIView add its extension to Pi, AIView can stop what must never happen, ask first before what is hard to undo, and pause. See [docs/control.md](../../docs/control.md).
