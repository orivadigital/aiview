# Narrator

Rules can say what a file is for and why a test failed when the message has a known shape. They cannot say what a piece of code _does_, turn a test named in English into Portuguese, or put an agent's thinking in plain words. That takes a model. The narrator is where one plugs in.

## What it is

```ts
interface Narrator {
  id: string;
  explain(request: NarrationRequest): Promise<Narration | undefined>;
}
```

A request is one of three things, each with the language of the person looking:

| Kind      | Carries                              | Comes back as                                           |
| --------- | ------------------------------------ | ------------------------------------------------------- |
| `code`    | the file path, the action, the lines | a summary, plus notes tied to line ranges               |
| `tests`   | the tests and their results          | a summary, plus what each test checks and why it failed |
| `thought` | what the agent wrote while reasoning | the same thought, short, in the person's language       |

## Rules it follows

- **Optional.** With no narrator, AIView shows what rules alone can say and leaves the agent's words in the language the agent used. Nothing breaks.
- **Asked for when looked at.** An explanation is requested when its scene is on screen and the action has finished, never ahead of time and never for actions still running.
- **Or when asked.** Every code scene, test run and thought has an **Explain** button, and an explained one has **Explain more**.
- **Paid for once.** Answers are cached by the exact request, so the same file in the same language is never explained twice.
- **Not part of the log.** Explanations are not events. The session log stays a faithful record of what the agent did; narration is a reading aid on top of it.
- **Set apart.** Narrated text sits in its own tinted block, apart from what the rules and the log say.

## Which model

Explaining a short snippet in three or four sentences is small work that happens dozens of times per session and has to arrive while the person is still looking. So the person's own AI is used, with:

- **The provider's light model by default**, with reasoning switched off where the provider allows it.
- **The next tier up only on "Explain more".**
- Either can be changed in settings.

| Provider      | Quick explanation               | "Explain more"                     | How reasoning is kept down  |
| ------------- | ------------------------------- | ---------------------------------- | --------------------------- |
| Anthropic     | `claude-haiku-5-5`              | `claude-sonnet-5-5`                | thinking off, effort `low`  |
| OpenAI        | `gpt-6-luna`                    | `gpt-6.1-terra`                    | `reasoning_effort: none`    |
| Google Gemini | `gemini-4-hydrogen`, effort low | `gemini-4-hydrogen`, effort medium | cannot be switched off      |
| xAI Grok      | `grok-4.3`                      | `grok-4.7`                         | `none` on 4.3, `low` on 4.7 |
| DeepSeek      | `deepseek-flash`                | `deepseek-v4-pro`                  | `thinking: disabled`        |
| Local         | the model the person runs       | the same                           | up to the model             |

Gemini has no light and middle pair: Hydrogen sits between the two, so one model is used at two effort levels.

Model names and reasoning switches were read from each provider's own documentation in December 2026. `gemini-4-hydrogen` is the exception: the name appears on Google's developer forum, not yet on the documentation pages read. The settings screen has a **Test** button that asks the provider which models the key offers and says so when a chosen name is not among them.

Anthropic is called through its official SDK. The other providers and local servers (Ollama, LM Studio, llama.cpp) all accept the chat-completions format, so one small client covers them.

## Keeping it cheap

Explanations are paid for with the person's tokens, so every part of the path is built to spend few:

| Rule                   | What it does                                                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Only what is looked at | A scene is explained after it has been on screen for half a second and its action has finished. Scrolling past costs nothing.                                                                                            |
| Only what is worth it  | Unasked, AIView explains new or changed code of a few lines, test runs with failures, and longer thoughts. Config files, reads, tiny edits, all-green test runs and one-line thoughts wait behind an **Explain** button. |
| Lean input             | At most 60 lines of code, 12 tests (failures first) or 1,200 characters of thought are sent, with long lines cut. "Explain more" raises these.                                                                           |
| Short output           | Answers use one-letter JSON keys and are capped at 140 to 380 tokens depending on the kind.                                                                                                                              |
| Never twice            | Answers are kept on disk by a fingerprint of the exact request and model. Reopening the app, or a second agent writing the same file, costs nothing.                                                                     |
| Two at a time          | At most two requests are in flight.                                                                                                                                                                                      |
| A daily allowance      | 200,000 tokens a day by default (50k and 1M are the other choices). When it is spent, unasked explanations stop until the next day; **Explain** still works.                                                             |
| Backing off            | A refused key or unknown model stops unasked requests until settings change. A rate limit pauses them for a minute.                                                                                                      |

The settings screen shows today's tokens, requests, and how many explanations were reused for free. A person can also choose "Only when I ask", and then nothing is sent until they press **Explain**.

Prompt caching is not used: the fixed part of the prompt is about a hundred tokens, below every provider's minimum for a cached prefix.

## Without a key: the app the person is signed in to

Someone who runs Claude Code, Codex, Gemini CLI or Antigravity is already signed in to it. AIView can ask that app one question from its command line and read the answer, so there is no key to create or paste. Settings lists the apps found on the computer first, and a first-time setup starts on one of them.

| App         | How it is asked                                                                                                             | Models                     |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Claude Code | `claude -p --output-format json --no-session-persistence --tools "" --strict-mcp-config --max-turns 1 --system-prompt-file` | `haiku`, then `sonnet`     |
| Codex       | `codex exec --ephemeral --skip-git-repo-check --sandbox read-only -`                                                        | the plan's own             |
| Gemini CLI  | `gemini --output-format json -m`                                                                                            | `flash-lite`, then `flash` |
| Antigravity | `agy -p --output-format json`                                                                                               | the plan's own             |

The native side runs only these four programs, with these switches and nothing from the window but a model name and the words of the question. The question goes in on standard input (Antigravity takes it as an argument), no shell is involved, and the app runs in an empty folder of AIView's own, so it finds no project to read or change. Claude and Codex are told not to save a session; Gemini and Antigravity have no switch for that, so the engine recognises AIView's own question and drops that session instead of showing it. Explanations asked this way count toward the limits of the person's plan, and the daily allowance applies as it does with a key; when an app does not report tokens, they are estimated from length.

These switches were read from each app's documentation in December 2026. Only Claude Code's were run for real, and only up to the point of an app that was not signed in. A live answer from each of the four is still to be checked by hand.

## Where the key lives

In the desktop app the key is pasted once and goes straight to the system keychain (Keychain on macOS, Credential Manager on Windows, Secret Service on Linux). It is never stored in the window and never handed back to it. Requests to a provider are made by the native side, which adds the key and refuses any address that is not that provider's own host over HTTPS; a local model must be on this computer and gets no key. Redirects are not followed.

## What exists today

All of the above, plus a scripted narrator for the demo that knows the demo's files by heart and makes no network calls. Provider calls are tested against recorded response shapes, not against live accounts.

## Privacy

A narrator that calls a provider sends it the lines being explained. That is the person's choice to make per provider, and a local model keeps everything on the machine. Files graded as secrets by the risk rules are never sent.
