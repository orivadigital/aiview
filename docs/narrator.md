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
- **Paid for once.** Answers are cached by the exact request, so the same file in the same language is never explained twice.
- **Not part of the log.** Explanations are not events. The session log stays a faithful record of what the agent did; narration is a reading aid on top of it.
- **Set apart.** Narrated text sits in its own tinted block, apart from what the rules and the log say.

## Which model

Explaining a short snippet in three or four sentences is small work that happens dozens of times per session and has to arrive while the person is still looking. So:

- **Default: the provider's light model**, at low reasoning effort.
- **On request ("explain this better"): the next tier up.**
- The person can change either in settings.

Planned defaults per provider. The model names below were collected from third-party listings in December 2026 and **must be checked against each provider's own documentation when its narrator is written**; they are a plan, not code.

| Provider  | Default (light)                 | On request                       |
| --------- | ------------------------------- | -------------------------------- |
| Anthropic | Claude Haiku 5.5                | Claude Sonnet 5.5                |
| Google    | Gemini 4 Hydrogen, effort low   | Gemini 4 Hydrogen, effort medium |
| OpenAI    | GPT-6 Luna                      | GPT-6.1 Terra                    |
| xAI       | Grok 4.3                        | Grok 4.7                         |
| DeepSeek  | DeepSeek Flash                  | DeepSeek V4 Pro                  |
| Local     | whichever model the person runs | the same                         |

Google has no pair that maps onto "light" and "middle": Hydrogen sits between the two, so the same model is used at two effort levels.

## What exists today

The interface, the cache, the request shapes, and the place explanations appear in the scenes. The demo ships a scripted narrator that knows the demo's own files by heart and makes no network calls. Narrators that call a real provider or a local model are not written yet.

## Privacy

A narrator that calls a provider sends it the lines being explained. That is the person's choice to make per provider, and a local model keeps everything on the machine. Files graded as secrets by the risk rules are never sent.
