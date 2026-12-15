import type { Beat, SessionView, Stage } from '@aiview/protocol';
import { describe, expect, it } from 'vitest';
import { beatOfTheMoment, stageOfTheMoment } from '../src/Monitor';

const beat = (id: string, over: Partial<Beat> = {}): Beat =>
  ({ id, kind: 'editing', status: 'done', ...over }) as Beat;

const research = {
  type: 'research',
  questions: [{ query: 'prices', results: 3, beatId: 'search' }],
  sources: [{ site: 'example.com', pages: [{ title: 'A', url: 'u', read: true, beatId: 'read' }] }],
} as unknown as Stage;
const kitchen = {
  type: 'kitchen',
  stations: [{ area: 'pages', items: [{ file: 'app/page.tsx', beatId: 'write' }] }],
} as unknown as Stage;
const plan = { type: 'plan', steps: [], beatId: 'todo' } as unknown as Stage;

const session = (beats: Beat[], stages: Stage[]) => ({ beats, stages }) as unknown as SessionView;

describe('the live view follows the agent', () => {
  it('shows the research while the agent searches and the app map once it writes code', () => {
    const stages = [plan, kitchen, research];
    const searching = session([beat('todo'), beat('search'), beat('read')], stages);
    expect(stageOfTheMoment(searching)?.type).toBe('research');
    const coding = session([...searching.beats, beat('write')], stages);
    expect(stageOfTheMoment(coding)?.type).toBe('kitchen');
  });

  it('rests on the plan only when the latest work is on no other stage', () => {
    expect(stageOfTheMoment(session([beat('write'), beat('todo')], [plan, kitchen]))?.type).toBe(
      'plan',
    );
    expect(stageOfTheMoment(session([beat('x')], []))).toBeUndefined();
  });

  it('forgets a stage whose work is long past', () => {
    const since = Array.from({ length: 9 }, (_, index) => beat(`step${index}`));
    const moved = session([beat('search'), ...since, beat('todo')], [research, plan]);
    expect(stageOfTheMoment(moved)?.type).toBe('plan');
  });

  it('keeps something to look at on screen while plain steps go by', () => {
    const code = beat('write', { scene: { type: 'code' } as Beat['scene'] });
    const beats = [
      beat('ask', { actor: 'you', text: 'build it' }),
      code,
      beat('run'),
      beat('run2'),
    ];
    expect(beatOfTheMoment(session(beats, []))?.id).toBe('write');
    // Too many plain steps later, the code is no longer what is happening.
    const later = [...beats, beat('a'), beat('b'), beat('c')];
    expect(beatOfTheMoment(session(later, []))?.id).toBe('c');
    expect(beatOfTheMoment(session([beats[0] as Beat], []))).toBeUndefined();
  });
});
