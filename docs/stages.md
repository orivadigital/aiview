# Stages

A session's history answers "what did it just do?". A stage answers a bigger question about the whole
session: "what is this app made of now?", "where did that claim come from?", "how far along is the plan?".

Stages are tabs next to the live view. A tab appears only when the session has something to put in it,
so a session that only edited two files has no tabs at all.

| Stage           | Appears when                                               | Shows                                                                  |
| --------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Plan**        | The agent keeps a checklist                                | The steps, which one it is on, and what was done under each            |
| **App map**     | It worked on three or more files in two or more areas      | Pages, addresses, data, logic, look, tests and settings, by area       |
| **Research**    | It asked questions and read at least two sources           | Each question, the sources opened for it, and what was taken from them |
| **Data**        | It defined or changed tables                               | Each table and its fields, and what was added or removed               |
| **Automations** | It wrote scheduled or triggered workflows                  | What starts each one, in words ("every day at 9:00"), and its steps    |
| **Look**        | It worked on colours, type or components                   | The palette and type it set, and the components it touched             |
| **Media**       | It made or changed images, video or audio                  | A gallery of what is new, changed and only looked at                   |
| **Game**        | The project uses a game engine                             | Scenes, the things in them, and the assets                             |
| **Safety**      | Something left the computer, cost money or touched secrets | Everything above level 1, what was asked and what you answered         |
| **Crew**        | The agent handed work to helpers                           | Who is doing what, in parallel, and what each one brought back         |

With more than one agent connected, **All agents** opens the control room: every session on one screen,
with what it is doing now, what is waiting for you, and its stages.

## How they are made

`buildStages(beats, subagents, working)` in [`packages/engine/src/stages.ts`](../packages/engine/src/stages.ts)
reads the session's beats and returns the stages. Like the rest of the engine it uses fixed rules, not a
language model: a Prisma `model` or a `CREATE TABLE` is a table, a file under `.github/workflows` is an
automation, a hex colour in a theme file is part of the palette.

That has two consequences worth knowing.

- A stage never invents. Everything in it links back to the beat it came from; click it and the live view
  scrolls there.
- A stage only knows what the agent did in this session. The app map is the part of the app the agent
  touched, not the whole project. It says so.

Stage shapes are part of the contract: see [`packages/protocol/src/stage.ts`](../packages/protocol/src/stage.ts).

## Adding one

1. Add its shape to the `Stage` union in the protocol.
2. Add a detector to `buildStages`. Make it strict: a tab that appears without good reason is worse than
   a missing one.
3. Add a component in [`packages/ui/src/Stages.tsx`](../packages/ui/src/Stages.tsx) and its words in every
   locale.
4. Add a demo script that should produce it, and one that should not, to `test/stages.test.ts`.
