import type { Beat } from '@aiview/protocol';
import { describe, expect, it } from 'vitest';
import { mergeBeats, STRING_KEYS, t } from '../src';

const beat = (id: string, lastSeq: number): Beat => ({
  id,
  seq: lastSeq,
  lastSeq,
  ts: 0,
  kind: 'reading',
  status: 'ok',
  phrase: { key: 'read.file' },
  facts: [],
  risk: { tier: 1, reasons: [] },
  count: 1,
  callIds: [],
});

describe('store', () => {
  it('replaces changed beats in place and keeps the rest untouched', () => {
    const a = beat('a', 1);
    const b = beat('b', 2);
    const b2 = { ...b, lastSeq: 3 };
    const c = beat('c', 4);
    const merged = mergeBeats([a, b], [b2, c]);
    expect(merged.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(merged[0]).toBe(a);
    expect(merged[1]).toBe(b2);
  });

  it('returns the same list when nothing changed, so React can skip work', () => {
    const list = [beat('a', 1)];
    expect(mergeBeats(list, [])).toBe(list);
  });
});

describe('strings', () => {
  it('exist in both languages', () => {
    for (const key of STRING_KEYS) {
      expect(t('pt-BR', key, {}), key).toBeTruthy();
      expect(t('en', key, {})).toBeTruthy();
    }
    expect(t('pt-BR', 'approval.allow')).toBe('Permitir');
  });
});
