import type { RequestQuestion } from '@credalent/evidence';
import { describe, expect, it } from 'vitest';
import { moved, questionError, toDraft, withQuestion } from './questions.ts';

const q = (id: string): RequestQuestion => ({
  id,
  type: 'short_text',
  label: id,
  help: null,
  required: false,
  options: [],
  competencyId: null,
  task: null,
  minutes: null,
  aiPolicy: null,
});

describe('the question list', () => {
  it('moves a question up or down, and not past either end', () => {
    const list = [q('a'), q('b'), q('c')];
    expect(moved(list, 'b', -1).map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(moved(list, 'c', 1).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('replaces a saved question where it was, and adds a new one last', () => {
    expect(withQuestion([q('a'), q('b')], { ...q('a'), label: 'A2' }).map((x) => x.label)).toEqual(['A2', 'b']);
    expect(withQuestion([q('a')], q('n')).map((x) => x.id)).toEqual(['a', 'n']);
  });

  it('a saved question goes back into the form as strings', () => {
    expect(
      toDraft({ ...q('a'), type: 'work_sample', minutes: 45, competencyId: 'c', task: 'T', aiPolicy: 'not_allowed' }),
    ).toMatchObject({
      minutes: '45',
      help: '',
      options: ['', ''],
      aiPolicy: 'not_allowed',
    });
  });

  it('an unknown issue reads as failed, never as its text', () => {
    expect(questionError('options_min')).toBe('options_min');
    expect(questionError('Sara Al Qahtani')).toBe('failed');
  });
});
