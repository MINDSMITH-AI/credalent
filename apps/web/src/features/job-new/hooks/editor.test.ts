/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import type { DraftCompetency, DraftResult, DraftRow } from '../domain/draft.ts';
import { initialNewJobState } from '../domain/jobNew.ts';
import { useCompetencyDraftController } from './useCompetencyDraftController.ts';
import { useNewJobController } from './useNewJobController.ts';

// AIV-P1-481 and AIV-P1-482: the scoring guide editor changes only what the recruiter changes, and a save moves to the
// saved job once.
const draftCompetencies = vi.fn<(form: FormData) => Promise<DraftResult>>();
const addJob = vi.fn();
const duplicateRubric = vi.fn<(jobId: string) => Promise<DraftCompetency[] | null>>();
const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace }) }));
vi.mock('../services/draftCompetencies.ts', () => ({ draftCompetencies: (f: FormData) => draftCompetencies(f) }));
vi.mock('../services/addJob.ts', () => ({ addJob: (...a: unknown[]) => addJob(...a) }));
vi.mock('../services/duplicateRubric.ts', () => ({ duplicateRubric: (id: string) => duplicateRubric(id) }));
const fileSkillForReview = vi.fn<(name: string) => Promise<void>>();
vi.mock('../services/fileSkill.ts', () => ({ fileSkillForReview: (n: string) => fileSkillForReview(n) }));
const clearDraft = vi.fn();
vi.mock('../services/draftStorage.ts', () => ({ clearDraft: (scope: string) => clearDraft(scope) }));

const jobType = 'software_engineering';
const competency = (name: string, weightPercent: number): DraftCompetency => ({
  name,
  evidenceExpected: '',
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
  why: null,
  excerpts: [],
  pack: null,
});
const drafted = (weights: Record<string, number>): DraftResult => ({
  status: 'drafted',
  competencies: Object.entries(weights).map(([name, weight]) => competency(name, weight)),
  leftOutNonSkill: false,
  leftOutLine: null,
  guardNotes: [],
  jobType,
  industry: null,
});
const GUIDE = {
  'Own product outcomes': 18,
  'Set product strategy': 14,
  'Lead discovery': 30,
  'Work with engineering': 38,
};

const draftGuide = async () => {
  draftCompetencies.mockResolvedValueOnce(drafted(GUIDE));
  const view = renderHook(() => useCompetencyDraftController(CATALOGUE_V1));
  await act(async () => view.result.current.onDraft(document.createElement('form')));
  return view;
};
const byName = (rows: readonly { name: string; id: string }[], name: string) =>
  rows.find((r) => r.name === name)?.id ?? '';
const weights = (rows: readonly { name: string; weightPercent: number }[]) =>
  Object.fromEntries(rows.map((r) => [r.name, r.weightPercent]));

beforeEach(() => vi.resetAllMocks());

describe('Feature: The scoring guide editor changes only what I change (AIV-P1-482)', () => {
  // SAFETY: mutation check: onChange set the weight through setRows (balanced) again -> this test failed (14 became 13)
  it('Scenario: Changing a weight does not move the others, and Balance the others previews before applying', async () => {
    const { result } = await draftGuide();
    act(() => result.current.onChange(byName(result.current.rows, 'Own product outcomes'), { weightPercent: 20 }));
    expect(weights(result.current.rows)).toEqual({ ...GUIDE, 'Own product outcomes': 20 });
    expect(result.current.total).toBe(102);

    act(() => result.current.onBalance());
    expect(result.current.balancing?.every((c) => c.name !== 'Own product outcomes')).toBe(true);
    expect(result.current.balancing?.length).toBeGreaterThan(0);
    // Nothing changes until the recruiter confirms.
    expect(result.current.total).toBe(102);
    act(() => result.current.onConfirmBalance());
    expect(result.current.total).toBe(100);
    expect(weights(result.current.rows)['Own product outcomes']).toBe(20);
  });

  it("Balance the others with a weight to fix shows that row's error instead of a preview", async () => {
    const { result } = await draftGuide();
    const id = byName(result.current.rows, 'Lead discovery');
    act(() => result.current.onChange(id, { weightPercent: 150 }));
    act(() => result.current.onBalance());
    expect([result.current.balancing, result.current.errors[id], result.current.editingId]).toEqual([
      null,
      { weight: true },
      id,
    ]);
  });

  // SAFETY: mutation check: onSaving ignored the total -> this test failed (a guide totalling 102 was saved)
  it('refuses Save until the weights total 100%', async () => {
    const { result } = await draftGuide();
    act(() => result.current.onChange(byName(result.current.rows, 'Lead discovery'), { weightPercent: 32 }));
    let allowed = true;
    act(() => {
      allowed = result.current.onSaving();
    });
    expect([allowed, result.current.totalRefused]).toEqual([false, true]);
  });

  // SAFETY: mutation check: onDone closed the row unconditionally -> this test failed (editingId was null)
  it.each([
    ['', 10, { name: true }],
    ['Board communication', 150, { weight: true }],
  ] as const)('Scenario Outline: Done refuses a bad row ("%s", %i)', async (name, weightPercent, error) => {
    const { result } = await draftGuide();
    act(() => result.current.onAdd());
    const id = result.current.editingId ?? '';
    act(() => result.current.onChange(id, { name, weightPercent }));
    act(() => result.current.onDone(id));
    expect(result.current.editingId).toBe(id);
    expect(result.current.errors[id]).toEqual(error);
    act(() => result.current.onChange(id, { name: 'Board communication', weightPercent: 10 }));
    expect(result.current.errors[id]).toBeUndefined();
    act(() => result.current.onDone(id));
    expect(result.current.editingId).toBeNull();
  });

  // SAFETY: mutation check: withPack dropped every row of the previous pack again -> this test failed (the row was gone)
  it('Scenario: Switching industry keeps what I added, says so, and Undo puts the industry back', async () => {
    const { result } = await draftGuide();
    act(() => result.current.onIndustry('payments_fintech'));
    const added = byName(result.current.rows, 'Reconciliation and settlement');
    act(() => result.current.onRestore(added));
    act(() => result.current.onIndustry('banking_islamic_finance'));
    expect(result.current.rows.find((r) => r.id === added)).toMatchObject({ removed: false });
    expect(result.current.industryKept).toBe(1);

    act(() => result.current.onUndoIndustry());
    expect([result.current.industry, result.current.industryKept]).toEqual(['payments_fintech', null]);
  });

  it('Scenario: Copy from an earlier job after drafting asks before replacing', async () => {
    const { result } = await draftGuide();
    act(() => result.current.onDuplicate('job-1', 'VP of Product · Leadership · 12 December 2026', 'VP of Product'));
    expect(result.current.copying).toEqual({ title: 'VP of Product', count: 4 });
    expect(duplicateRubric).not.toHaveBeenCalled();
    act(() => result.current.onCancelCopy());
    expect([result.current.copying, result.current.rows.length]).toEqual([null, 4]);

    duplicateRubric.mockResolvedValueOnce([
      { ...competency('Set product strategy', 100), origin: 'added_by_recruiter' },
    ]);
    act(() => result.current.onDuplicate('job-1', 'VP of Product · Leadership · 12 December 2026', 'VP of Product'));
    await act(async () => result.current.onConfirmCopy());
    expect(result.current.rows.map((r) => r.name)).toEqual(['Set product strategy']);
  });
});

const form = () => {
  const data = new FormData();
  data.set('jobType', jobType);
  data.set('title', 'Refresh test');
  return data;
};

describe('Feature: Add a job never loses my work or saves twice (AIV-P1-481)', () => {
  // SAFETY: mutation check: removed the previous.saved short-circuit in useNewJobController -> this test failed (two saves)
  it('Scenario: A double click saves one job, with one request id, and moves to the saved job', async () => {
    addJob.mockResolvedValue({ ...initialNewJobState(jobType), saved: true, jobId: 'j1', rubricVersionId: 'v1' });
    const { result } = renderHook(() => useNewJobController(jobType, CATALOGUE_V1, 'w1:u1'));
    await act(async () => {
      result.current.action(form());
      result.current.action(form());
    });
    expect(addJob).toHaveBeenCalledOnce();
    const posted = addJob.mock.calls[0]?.[1] as FormData | undefined;
    expect(String(posted?.get('requestId'))).toMatch(/^[0-9a-f-]{36}$/);
    expect(replace).toHaveBeenCalledWith('/app/jobs/j1/rubric?saved=1');
    // The kept draft is cleared on save.
    expect(clearDraft).toHaveBeenCalledExactlyOnceWith('w1:u1');
  });

  // SAFETY: mutation check: fieldErrors returned the submit's errors as they were -> this test failed (errors stayed)
  it('Scenario (AIV-P1-482): Errors clear once the field is fixed', async () => {
    addJob.mockResolvedValue({ ...initialNewJobState(''), errors: { title: true, jobType: true } });
    const { result } = renderHook(() => useNewJobController('', CATALOGUE_V1, 'w1:u1'));
    await act(async () => result.current.action(new FormData()));
    expect(result.current.fieldErrors()).toEqual({ title: true, jobType: true });
    act(() => result.current.onJobTypeChange('sales'));
    expect(result.current.fieldErrors()).toEqual({ title: true });
    act(() => result.current.onTitleChange('QA Client Two'));
    expect(result.current.fieldErrors()).toEqual({});
    // Emptied again, it is re-checked.
    act(() => result.current.onTitleChange(' '));
    expect(result.current.fieldErrors()).toEqual({ title: true });
  });
});

describe('Feature: Skills shown as tags on each competency (AIV-P1-670)', () => {
  const skillOptions = [
    { key: 'prompting', name: 'Prompting', names: ['Prompting', 'Prompt engineering'] },
    { key: 'genai', name: 'GenAI', names: ['GenAI'] },
  ];
  const withSkills = async () => {
    draftCompetencies.mockResolvedValueOnce({
      ...drafted(GUIDE),
      skills: [
        { key: 'genai', source: 'platform', name: 'GenAI', competency: 'Own product outcomes' },
        { key: 'llms', source: 'platform', name: 'LLMs', competency: 'own product outcomes' },
      ],
    } as DraftResult);
    const view = renderHook(() => useCompetencyDraftController(CATALOGUE_V1, skillOptions));
    await act(async () => view.result.current.onDraft(document.createElement('form')));
    return view;
  };
  const posted = (view: Awaited<ReturnType<typeof withSkills>>) =>
    JSON.parse(view.result.current.skills.json) as { key: string; competencies: string[] }[];

  it('Scenario: the drafted skills sit under their competency, once, and are what the save posts', async () => {
    const { result } = await withSkills();
    const id = byName(result.current.rows, 'Own product outcomes');
    expect(result.current.skills.forRow(id).map((t) => t.name)).toEqual(['GenAI', 'LLMs']);
    expect(posted({ result } as never).map((t) => [t.key, t.competencies])).toEqual([
      ['genai', ['Own product outcomes']],
      ['llms', ['Own product outcomes']],
    ]);
  });

  it('Scenario: Add a skill from the catalogue (by an alias too), and the weights do not move', async () => {
    const view = await withSkills();
    const { result } = view;
    const id = byName(result.current.rows, 'Lead discovery');
    act(() => result.current.skills.onAdd(id, ' prompt engineering '));
    expect(result.current.skills.forRow(id)).toEqual([
      { rowId: id, key: 'prompting', source: 'platform', name: 'Prompting' },
    ]);
    expect(weights(result.current.rows)).toEqual(GUIDE);
    expect(fileSkillForReview).not.toHaveBeenCalled();
  });

  it('Scenario: Add a skill the catalogue does not have: a tag, filed for review, not posted as a requirement', async () => {
    fileSkillForReview.mockResolvedValue(undefined);
    const view = await withSkills();
    const { result } = view;
    const id = byName(result.current.rows, 'Lead discovery');
    act(() => result.current.skills.onAdd(id, 'Card dispute flows'));
    expect(result.current.skills.forRow(id)).toMatchObject([{ key: null, name: 'Card dispute flows' }]);
    expect(fileSkillForReview).toHaveBeenCalledWith('Card dispute flows');
    expect(posted(view).map((t) => t.key)).toEqual(['genai', 'llms']);
  });

  // AIV-P1-696: a skill may sit under several competencies, and the save posts it once with all of them.
  it('Scenario: Remove a skill tag; a skill under two competencies is posted once', async () => {
    const view = await withSkills();
    const { result } = view;
    const id = byName(result.current.rows, 'Own product outcomes');
    act(() => result.current.skills.onRemove(id, 'LLMs'));
    expect(result.current.skills.forRow(id).map((t) => t.name)).toEqual(['GenAI']);
    act(() => result.current.skills.onAdd(byName(result.current.rows, 'Lead discovery'), 'genai'));
    act(() => result.current.skills.onAdd(id, 'GenAI'));
    expect(posted(view)).toEqual([
      { key: 'genai', source: 'platform', competencies: ['Own product outcomes', 'Lead discovery'] },
    ]);
  });

  it('Scenario: Pick a suggested skill; until then it is offered, never saved (AIV-P1-696)', async () => {
    fileSkillForReview.mockResolvedValue(undefined);
    draftCompetencies.mockResolvedValueOnce({
      ...drafted(GUIDE),
      skills: [
        { key: 'prompting', source: 'platform', name: 'Prompting', competency: 'Lead discovery', suggested: true },
        { key: null, source: 'platform', name: 'Interview synthesis', competency: 'Lead discovery', suggested: true },
      ],
    } as DraftResult);
    const view = renderHook(() => useCompetencyDraftController(CATALOGUE_V1, skillOptions));
    await act(async () => view.result.current.onDraft(document.createElement('form')));
    const { result } = view;
    const id = byName(result.current.rows, 'Lead discovery');
    expect(result.current.skills.forRow(id).every((t) => t.suggested)).toBe(true);
    expect(posted(view)).toEqual([]);
    act(() => result.current.skills.onPick(id, 'Prompting'));
    expect(posted(view)).toEqual([{ key: 'prompting', source: 'platform', competencies: ['Lead discovery'] }]);
    expect(fileSkillForReview).not.toHaveBeenCalled();
    act(() => result.current.skills.onPick(id, 'Interview synthesis'));
    expect(fileSkillForReview).toHaveBeenCalledWith('Interview synthesis');
    expect(result.current.skills.forRow(id).some((t) => t.suggested)).toBe(false);
  });

  it('Scenario: A new competency takes skills too, and follows its renames; a removed one posts none', async () => {
    const view = await withSkills();
    const { result } = view;
    act(() => result.current.onAdd());
    const id = result.current.editingId ?? '';
    act(() => result.current.onChange(id, { name: 'Writes clear product specs', weightPercent: 10 }));
    act(() => result.current.skills.onAdd(id, 'Prompting'));
    act(() => result.current.onChange(id, { name: 'Writes product specs' }));
    expect(posted(view).find((t) => t.key === 'prompting')?.competencies).toEqual(['Writes product specs']);
    act(() => result.current.onRemove(id));
    expect(posted(view).map((t) => t.key)).not.toContain('prompting');
  });
});

// AIV-P1-697: after a refresh, "Your description" comes back with the kept draft, its numbers and its left-out lines.
describe('Feature: Your description survives a refresh', () => {
  it('restores the drafted description with each kept competency numbered and its line marked', () => {
    const description = 'You lead discovery with merchants. 5+ years experience.';
    const quote = 'You lead discovery with merchants.';
    const { result } = renderHook(() => useCompetencyDraftController(CATALOGUE_V1));
    const row: DraftRow = {
      id: 'r1',
      removed: false,
      name: 'Lead discovery',
      evidenceExpected: 'Discovery notes',
      weightPercent: 100,
      levelNeeded: 3,
      type: 'mandatory',
      origin: 'from_description',
      why: null,
      excerpts: [{ text: quote, start: 0, end: quote.length }],
      pack: null,
    };
    act(() =>
      result.current.restore({
        values: { description: ` ${description} ` } as never,
        rows: [row],
        typed: [],
        skills: [],
        industry: null,
        drafted: {
          jobType: 'product_management',
          industry: null,
          leftOutNonSkill: true,
          leftOutLine: null,
          guardNotes: [{ kind: 'left_out', line: '5+ years experience.', reason: 'years' }],
        },
        copiedFrom: null,
      }),
    );
    expect(result.current.description).toEqual({
      text: description,
      numbers: { r1: 1 },
      citations: [{ start: 0, end: quote.length, sourceId: 'r1' }],
    });
  });
});

const added = async () => {
  draftCompetencies.mockResolvedValueOnce(drafted(GUIDE));
  const view = renderHook(() => useCompetencyDraftController(CATALOGUE_V1));
  await act(async () => view.result.current.onDraft(document.createElement('form')));
  return view;
};

describe('AIV-P1-E23: new rows and rebalanced weights', () => {
  // SAFETY: mutation check: errors read every row once checked -> this test failed (a new row had an error)
  it('a new row has no name error until it is left or saved', async () => {
    const view = await added();
    act(() => void view.result.current.onSaving());
    act(() => view.result.current.onAdd());
    const id = view.result.current.editingId ?? '';
    expect(view.result.current.errors[id]).toBeUndefined();
    act(() => view.result.current.onTouch(id));
    expect(view.result.current.errors[id]).toEqual({ name: true });
  });

  it('a nameless row blocks Save and opens to be fixed (AIV-P1-010)', async () => {
    const view = await added();
    act(() => view.result.current.onAdd());
    const id = view.result.current.editingId ?? '';
    let allowed = true;
    act(() => {
      allowed = view.result.current.onSaving();
    });
    expect([allowed, view.result.current.editingId, view.result.current.errors[id]]).toEqual([
      false,
      id,
      { name: true },
    ]);
  });

  it('says so when adding a row changed the other weights', async () => {
    const view = await added();
    expect(view.result.current.rebalanced).toBe(false);
    act(() => view.result.current.onAdd());
    expect(view.result.current.rebalanced).toBe(true);
    act(() => view.result.current.onChange(view.result.current.editingId ?? '', { name: 'Mentoring' }));
    expect(view.result.current.rebalanced).toBe(false);
  });
});
