# Contributing to AIView

Thanks for wanting to help. AIView exists so that people who do not program can follow and steer what AI agents do. Keep that person in mind and most decisions make themselves.

## Ways to help

- **Tell us what confused you.** If a sentence in the app did not make sense to you, that is a bug. Open an issue with a screenshot.
- **Add an agent.** A connector is usually one file that turns an agent's output into AIView events. See [docs/connectors.md](docs/connectors.md).
- **Improve a translation.** Phrases live in `packages/engine/src/phrases.ts`, interface text in `packages/ui/src/strings.ts`.
- **Fix a bug or build a feature.** For anything larger than a small fix, open an issue first so we can agree on the shape before you spend time on it.

## Getting set up

You need Node 22+, pnpm 10+, and Rust (stable). On Linux, also the [Tauri system packages](https://tauri.app/start/prerequisites/).

```sh
pnpm install
pnpm dev:web     # the interface in a browser, with demo agents (no Rust needed)
pnpm dev         # the desktop app
```

Before you open a pull request:

```sh
pnpm lint && pnpm typecheck && pnpm test
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

## How the code is organized

| Where                  | What                                                              |
| ---------------------- | ----------------------------------------------------------------- |
| `packages/protocol`    | The event contract. Types and validation only.                    |
| `packages/engine`      | Events in, human-readable view out. Pure TypeScript, no I/O.      |
| `packages/connector-*` | One per agent. Reads what the agent emits.                        |
| `packages/ui`          | The interface, shared by every shell.                             |
| `apps/desktop`         | The desktop app: a small Rust (Tauri) shell around the interface. |
| `apps/web`             | The website.                                                      |

Read [docs/architecture.md](docs/architecture.md) for how the pieces fit.

## Ground rules

- **Plain language first.** Any text a person reads must make sense to someone who has never opened a terminal. Technical detail belongs in the Detailed and Technical lenses.
- **Describe what happened, not what the agent says happened.** Beats are built from actions (a file changed, a command ran), never from the model's narration alone.
- **Risk rules are deterministic.** No model decides whether something needs approval.
- **Observe, do not wrap.** AIView never starts agents and never sits between a person and their agent.
- **Calm interface.** No new borders, icons or colours without a reason. Colour means something needs attention.
- **Permissive dependencies only.** MIT, Apache-2.0, BSD, ISC and the like. `pnpm check:licenses` checks this in CI.
- **Tests for behaviour.** New parsing or risk rules come with a fixture or a test case.

## Pull requests

- Keep them focused; one change per PR.
- Add a changeset if the change affects users: `pnpm changeset`.
- Include a screenshot or short recording for anything visual, in light and dark.

By contributing you agree that your work is released under the [MIT license](LICENSE).
