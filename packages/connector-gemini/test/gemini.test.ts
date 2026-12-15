import { Engine, type FileSnapshot } from '@aiview/engine';
import { describe, expect, it } from 'vitest';
import { GeminiSession, gemini, identify } from '../src';

const file = '/home/me/.gemini/tmp/ab12/chats/session-2026-12-15T04-20-9f8e7d6c.json';
const at = (second: number) => `2026-12-15T04:20:${String(second).padStart(2, '0')}.000Z`;

const user = { id: 'm1', timestamp: at(0), type: 'user', content: 'Add a contact page' };
const acting = (status?: string) => ({
  id: 'm2',
  timestamp: at(3),
  type: 'gemini',
  content: 'I will create the page.',
  model: 'gemini-4-hydrogen',
  thoughts: [
    {
      subject: 'Planning the page',
      description: 'A form with name and message is enough.',
      timestamp: at(2),
    },
  ],
  tokens: { input: 1000, output: 80, cached: 400, thoughts: 20, tool: 0, total: 1100 },
  toolCalls: [
    {
      id: 'write_file-1',
      name: 'write_file',
      args: {
        file_path: '/home/me/site/contact.html',
        content: '<form>\n  <input name="name">\n</form>\n',
      },
      ...(status
        ? {
            status,
            result: [
              {
                functionResponse: {
                  id: 'write_file-1',
                  name: 'write_file',
                  response: { output: 'Wrote contact.html' },
                },
              },
            ],
          }
        : {}),
    },
  ],
});
const done = {
  id: 'm3',
  timestamp: at(6),
  type: 'gemini',
  content: 'The contact page is ready.',
  model: 'gemini-4-hydrogen',
};
const whole = (...messages: unknown[]) =>
  JSON.stringify({
    sessionId: '9f8e7d6c-0000',
    projectHash: 'ab12',
    startTime: at(0),
    lastUpdated: at(9),
    messages,
  });

describe('Gemini CLI session', () => {
  it('reports only what was not there the last time the file was read', () => {
    const session = new GeminiSession(file, 'x');
    expect(session.read(whole(user)).map((event) => event.type)).toEqual([
      'session.started',
      'turn.started',
    ]);
    expect(session.read(whole(user)).length).toBe(0);
    expect(session.read(whole(user, acting())).map((event) => event.type)).toEqual([
      'reasoning',
      'message',
      'tool.started',
      'usage',
    ]);
    // The same message, rewritten with the tool's result.
    expect(session.read(whole(user, acting('success')))).toMatchObject([
      { type: 'tool.finished', ok: true, output: 'Wrote contact.html' },
    ]);
    expect(session.read(whole(user, acting('success'), done)).map((event) => event.type)).toEqual([
      'message',
      'turn.ended',
    ]);
  });

  it('waits when the file is caught half written', () => {
    const session = new GeminiSession(file, 'x');
    expect(session.read('{"sessionId":"a","messages":[{"id"')).toEqual([]);
    expect(session.read(whole(user)).length).toBe(2);
  });
});

describe('Gemini CLI in the engine', () => {
  it('becomes scenes a person can follow', () => {
    let push: ((snapshot: FileSnapshot) => void) | undefined;
    const engine = new Engine();
    engine.use(
      gemini({
        subscribe(listener) {
          push = listener;
          return () => {};
        },
      }),
    );
    void engine.start();
    expect(identify(file)).toBe('session-2026-12-15T04-20-9f8e7d6c');
    push!({ file, text: whole(user, acting()) });
    expect(engine.view('gemini:9f8e7d6c-0000')).toMatchObject({ status: 'working' });
    push!({ file, text: whole(user, acting('success'), done) });
    const view = engine.view('gemini:9f8e7d6c-0000')!;
    expect(view).toMatchObject({ status: 'idle', model: 'gemini-4-hydrogen' });
    expect(view.source.agent).toBe('Gemini CLI');
    expect(view.beats.find((beat) => beat.scene?.type === 'code')).toBeTruthy();
  });
});
