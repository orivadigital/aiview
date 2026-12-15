# @aiview/connector-codex

Watches Codex for [AIView](../../README.md) by reading the records the agent already keeps. It only watches: nothing is installed into the agent and nothing changes for it.

```ts
import { Engine } from '@aiview/engine';
import { codex } from '@aiview/connector-codex';

const engine = new Engine();
engine.use(codex(feed)); // `feed` is a `LineFeed`: whatever delivers the agent's files
await engine.start();
```

The parser is separate from where the files come from, so it runs the same in the desktop app, in an IDE extension and in tests. See [docs/connectors.md](../../docs/connectors.md).
