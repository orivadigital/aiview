# Security

AIView reads what your agents do, and it will be able to stop them. A bug here can hide a dangerous action or leak what an agent saw, so reports are taken seriously.

## Reporting a vulnerability

Please do not open a public issue. Use **Security → Report a vulnerability** on this repository (GitHub private vulnerability reporting). You will get a reply within a few days.

Include what you did, what happened, and what you expected. A transcript line or event that reproduces it is ideal; remove anything private first.

## What matters most

- An action shown as safer than it is, or not shown at all.
- A way for agent output (a file name, a command, a web page) to run code in the AIView window or reach the local machine through it.
- Anything that sends your data off your computer. AIView is local-only by design: it makes no network requests of its own.
- A way for another program or website to talk to AIView's local endpoints.

## Design rules that keep this small

- The native side only reads files that agents already write, and only from known locations.
- The window runs under a strict Content Security Policy with no remote content, and agent output is always rendered as text.
- Risk levels come from fixed rules on the action itself, never from what a model says about it.
- Dependencies must be MIT, Apache-2.0, BSD, ISC or similarly permissive; CI checks this.

## Supported versions

Until 1.0, only the latest release receives fixes.
