import { RELEASED_TEMPLATE_VERSIONS } from '@credalent/ai';
import { describe, expect, it, vi } from 'vitest';
import type { ModelChange } from '../domain/modelChanges.ts';
import { modelChangeUseCases, type ModelChangeStore } from './modelChanges.ts';

const PIA = '0190d4a2-0000-7000-8000-000000000009';
const GOOD = {
  version: '2026.12',
  releasedOn: '2026-12-09',
  sentence: 'Interview scorecards now cite the question they answer.',
  templateVersions: [RELEASED_TEMPLATE_VERSIONS[0] ?? ''],
};
const STORED: ModelChange = { id: 'e1', ...GOOD };

function setup() {
  const store = {
    list: vi.fn(async () => [STORED]),
    add: vi.fn<ModelChangeStore['add']>(async () => 'e1'),
    lock: vi.fn(async () => STORED),
    versionExists: vi.fn(async () => false),
    setSentence: vi.fn(async () => {}),
    recordPlatform: vi.fn<ModelChangeStore['recordPlatform']>(async () => {}),
  };
  const cases = modelChangeUseCases({
    inTransaction: (work) => work(store),
    now: () => new Date('2026-12-09T12:00:00Z'),
  });
  return { store, cases };
}

describe('the model change log (AIV-P5-073)', () => {
  // SAFETY: mutation check: removed refuseIdentifiers from sentenceOf -> the email, phone and web address cases failed
  // SAFETY: mutation check: removed the released-version check -> the 'made.up@1' case failed
  it.each([
    [{ sentence: 'Fixed the score for sara@example.com' }, 'email'],
    [{ sentence: 'Ask on +971 50 123 4567 about this.' }, 'phone'],
    [{ sentence: 'See https://portfolio.credalent.example/sara for why.' }, 'url'],
    [{ sentence: '   ' }, 'sentence_required'],
    [{ sentence: 'a'.repeat(241) }, 'sentence_long'],
    [{ version: 'Nov release' }, 'version_form'],
    [{ templateVersions: ['made.up@1'] }, 'prompt_unreleased'],
    [{ releasedOn: '2026-12-10' }, 'date_future'],
    [{ releasedOn: '2026-02-30' }, 'date_required'],
    [{ releasedOn: '' }, 'date_required'],
  ])('refuses %j and saves nothing', async (patch, code) => {
    const { store, cases } = setup();
    await expect(cases.preview({ ...GOOD, ...patch })).rejects.toMatchObject({ code });
    await expect(cases.add({ ...GOOD, ...patch }, PIA)).rejects.toMatchObject({ code });
    expect(store.add).not.toHaveBeenCalled();
    expect(store.recordPlatform).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: preview called store.add -> this test failed
  it('a preview writes nothing', async () => {
    const { store, cases } = setup();
    await expect(cases.preview(GOOD)).resolves.toEqual(GOOD);
    expect(store.add).not.toHaveBeenCalled();
    expect(store.recordPlatform).not.toHaveBeenCalled();
  });

  it('a correction needs a reason that names nobody, and a new sentence', async () => {
    const { store, cases } = setup();
    const reason = 'Wrong number of past assessments';
    for (const [input, code, about] of [
      [{ sentence: 'New words.', reason: 'short' }, 'reason_required', 'reason'],
      [{ sentence: 'New words.', reason: 'Asked by sara@example.com' }, 'email', 'reason'],
      [{ sentence: 'Ask sara@example.com.', reason }, 'email', undefined],
      [{ sentence: GOOD.sentence, reason }, 'unchanged', undefined],
    ] as const)
      await expect(cases.correct('e1', input, PIA)).rejects.toMatchObject({ code, about });
    expect(store.setSentence).not.toHaveBeenCalled();
    await cases.correct('e1', { sentence: 'New words.', reason }, PIA);
    expect(store.recordPlatform).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'model_change.corrected',
        note: reason,
        before: { modelVersion: '2026.12', modelSentence: GOOD.sentence },
        after: { modelVersion: '2026.12', modelSentence: 'New words.' },
      }),
    );
  });
});
