/** @vitest-environment jsdom */
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DraftCompetency, DraftResult, KeptDraft } from '../domain/draft.ts';
import { factsToValues } from '../domain/jobFacts.ts';
import type { NewJobValues } from '../domain/jobNew.ts';
import { draftCompetencies } from '../services/draftCompetencies.ts';
import { clearDraft, readDraft, readSavedDraft, writeDraft, writeSavedDraft } from '../services/draftStorage.ts';
import { fileSkillForReview } from '../services/fileSkill.ts';
import { useCompetencyDraftController } from './useCompetencyDraftController.ts';
import { useUnsavedJobController } from './useUnsavedJobController.ts';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../services/draftCompetencies.ts', () => ({ draftCompetencies: vi.fn() }));
vi.mock('../services/duplicateRubric.ts', () => ({ duplicateRubric: vi.fn() }));
vi.mock('../services/startFromTemplate.ts', () => ({ startFromTemplate: vi.fn() }));
vi.mock('../services/fileSkill.ts', () => ({ fileSkillForReview: vi.fn(async () => undefined) }));

// AIV-P1-743: the skills under each competency survive a refresh. The real controllers over the real sessionStorage; a
// remount is the refresh. Synthetic job text only.
const competency = (name: string): DraftCompetency => ({
  name,
  evidenceExpected: `Shipped work on ${name.toLowerCase()}`,
  weightPercent: 20,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
  why: null,
  excerpts: [],
  pack: null,
});
const names = ['Assistants', 'Evaluation', 'Python services', 'Cost', 'Mentoring'];
const stated = (under: string, name: string, quote?: string) => ({
  key: name.toLowerCase(),
  source: 'platform' as const,
  name,
  competency: under,
  ...(quote && { quote }),
});
const drafted: DraftResult = {
  status: 'drafted',
  competencies: names.map(competency),
  leftOutNonSkill: false,
  leftOutLine: null,
  guardNotes: [],
  jobType: 'ai_llm_engineering',
  industry: null,
  skills: [
    stated('Assistants', 'Prompting', 'Ship LLM assistants.'),
    stated('Assistants', 'Agents'),
    { ...stated('Assistants', 'Retrieval'), suggested: true },
    { ...stated('Assistants', 'Guardrails'), suggested: true },
    stated('Evaluation', 'Evals'),
    stated('Python services', 'Python'),
  ],
  skillsForReview: 1,
  skillsUnavailable: true,
};
const values = {
  jobType: 'ai_llm_engineering',
  title: 'AI Engineer',
  description: 'Ship LLM assistants.',
  team: '',
  clientId: '',
  location: '',
  hiringOwnerUserId: '',
  workMode: '',
  notes: '',
  applicationsCloseOn: '',
  seniorityTrack: '',
  seniorityLevel: '',
  ...factsToValues(null),
} as NewJobValues;
const noop = () => undefined;

const page = () =>
  renderHook(() => {
    const draft = useCompetencyDraftController(CATALOGUE_V1);
    const unsaved = useUnsavedJobController({
      scope: 'w1:u1',
      unsaved: draft.rows.length > 0,
      values,
      kept: draft.kept,
      restoreValues: noop,
      restoreRows: draft.restore,
      onReset: noop,
    });
    return { draft, unsaved };
  });
type Page = ReturnType<typeof page>['result'];

async function draftedPage() {
  vi.mocked(draftCompetencies).mockResolvedValue(drafted);
  const shown = page();
  const form = document.createElement('form');
  await act(async () => shown.result.current.draft.onDraft(form));
  return shown;
}
const id = (result: Page, name: string) => result.current.draft.rows.find((row) => row.name === name)?.id ?? '';
const under = (result: Page, name: string) =>
  result.current.draft.skills.forRow(id(result, name)).map((tag) => (tag.suggested ? `(${tag.name})` : tag.name));
const shownState = (result: Page) => ({
  tags: result.current.draft.rows.map((row) => result.current.draft.skills.forRow(row.id)),
  summary: result.current.draft.summary,
  forReview: result.current.draft.skills.forReview,
  unavailable: result.current.draft.result.status === 'drafted' && result.current.draft.result.skillsUnavailable,
  posted: result.current.draft.skills.json,
});

beforeEach(() => {
  vi.clearAllMocks();
  clearDraft('w1:u1');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AIV-P1-743: skills survive a refresh', () => {
  // SAFETY: mutation check: `skills` left out of the kept draft -> this test failed (no tags after the remount)
  // SAFETY: mutation check: restore did not set the tags -> this test failed (no tags after the remount)
  it('brings back every tag, the summary, the notices and what the save posts, asking for nothing again', async () => {
    const first = await draftedPage();
    const assistants = id(first.result, 'Assistants');
    act(() => first.result.current.draft.skills.onPick(assistants, 'Retrieval'));
    act(() => first.result.current.draft.skills.onRemove(assistants, 'Agents'));
    act(() => first.result.current.draft.skills.onAdd(assistants, 'Red teaming'));
    const before = shownState(first.result);
    expect(under(first.result, 'Assistants')).toEqual(['Prompting', 'Retrieval', '(Guardrails)', 'Red teaming']);
    expect(before.summary.missing).toHaveLength(2);
    expect([before.forReview, before.unavailable]).toEqual([1, true]);
    expect(before.posted).toContain('retrieval');
    expect(before.posted).not.toContain('guardrails');
    first.unmount();
    vi.clearAllMocks();

    const { result } = page();
    expect(result.current.unsaved.restored).toBe(true);
    expect(shownState(result)).toEqual(before);
    expect(draftCompetencies).not.toHaveBeenCalled();
    expect(fileSkillForReview).not.toHaveBeenCalled();
  });

  it('keeps the skill of a row added by hand and of a removed row that is restored', async () => {
    const first = await draftedPage();
    act(() => first.result.current.draft.onAdd());
    const added = first.result.current.draft.rows.at(-1)?.id ?? '';
    act(() => first.result.current.draft.skills.onAdd(added, 'Red teaming'));
    const python = id(first.result, 'Python services');
    act(() => first.result.current.draft.onRemove(python));
    first.unmount();

    const { result } = page();
    expect(result.current.draft.skills.forRow(added).map((tag) => tag.name)).toEqual(['Red teaming']);
    act(() => result.current.draft.onRestore(python));
    expect(under(result, 'Python services')).toEqual(['Python']);
  });

  it.each(['an earlier job', 'a role template'])('keeps a skill under a competency from %s', async (from) => {
    const { duplicateRubric } = await import('../services/duplicateRubric.ts');
    const { startFromTemplate } = await import('../services/startFromTemplate.ts');
    vi.mocked(duplicateRubric).mockResolvedValue([competency('Copied')]);
    vi.mocked(startFromTemplate).mockResolvedValue({
      name: 'Template',
      competencies: [competency('Copied')],
      skipped: 0,
    });
    const first = page();
    await act(async () =>
      from === 'an earlier job'
        ? first.result.current.draft.onDuplicate('j1', 'Earlier job', 'Earlier job')
        : first.result.current.draft.onTemplate('t1', 'Template'),
    );
    act(() => first.result.current.draft.skills.onAdd(id(first.result, 'Copied'), 'Red teaming'));
    first.unmount();

    expect(under(page().result, 'Copied')).toEqual(['Red teaming']);
  });

  // SAFETY: mutation check: the saved-snapshot comparison ignored `skills` -> this test failed (still said as saved)
  it('a change to a skill alone after "Save draft" is not saved, and Leave goes back to the saved skills', async () => {
    const first = await draftedPage();
    act(() => first.result.current.unsaved.onSaveDraft());
    expect(first.result.current.unsaved.draftSaved).toBe(true);
    act(() => first.result.current.draft.skills.onRemove(id(first.result, 'Evaluation'), 'Evals'));
    expect(first.result.current.unsaved.draftSaved).toBe(false);
    const link = document.body.appendChild(Object.assign(document.createElement('a'), { href: '/app/jobs' }));
    act(() => link.click());
    expect(first.result.current.unsaved.leaving).toBe(true);
    act(() => first.result.current.unsaved.onLeave());
    link.remove();
    first.unmount();

    expect(under(page().result, 'Evaluation')).toEqual(['Evals']);
  });

  // SAFETY: mutation check: every tag written, not only the rows' -> this test failed (the replaced rows' tags kept)
  it('keeps no tag of the rows a copy replaced', async () => {
    const { duplicateRubric } = await import('../services/duplicateRubric.ts');
    vi.mocked(duplicateRubric).mockResolvedValue([competency('Copied')]);
    const { result } = await draftedPage();
    expect(readDraft('w1:u1')?.skills).not.toEqual([]);
    act(() => result.current.draft.onDuplicate('j1', 'Earlier job', 'Earlier job'));
    await act(async () => result.current.draft.onConfirmCopy());
    expect(result.current.draft.rows.map((row) => row.name)).toEqual(['Copied']);
    expect(readDraft('w1:u1')?.skills).toEqual([]);
  });

  it('keeps a deprecated competency flagged, and its saved draft still reads as saved', async () => {
    const { duplicateRubric } = await import('../services/duplicateRubric.ts');
    vi.mocked(duplicateRubric).mockResolvedValue([{ ...competency('Copied'), deprecated: true }]);
    const first = page();
    await act(async () => first.result.current.draft.onDuplicate('j1', 'Earlier job', 'Earlier job'));
    act(() => first.result.current.unsaved.onSaveDraft());
    first.unmount();

    const { result } = page();
    expect(result.current.draft.rows[0]?.deprecated).toBe(true);
    expect(result.current.unsaved.draftSaved).toBe(true);
  });

  it('still reads a draft saved before this change as saved', () => {
    const old = {
      values,
      rows: [],
      typed: [],
      industry: null,
      drafted: { jobType: 'x', industry: null, leftOutNonSkill: false, leftOutLine: null, guardNotes: [] },
      copiedFrom: null,
    } as unknown as KeptDraft;
    writeDraft('w1:u1', old);
    writeSavedDraft('w1:u1', old);
    expect(page().result.current.unsaved.draftSaved).toBe(true);
  });

  it('"Start again" leaves no skill in this tab', async () => {
    const { result } = await draftedPage();
    act(() => result.current.unsaved.onSaveDraft());
    act(() => result.current.unsaved.onStartAgain());
    expect([readDraft('w1:u1'), readSavedDraft('w1:u1')]).toEqual([null, null]);
  });

  it('keeps working when the browser refuses to store the draft', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const { result } = await draftedPage();
    act(() => result.current.draft.skills.onAdd(id(result, 'Cost'), 'Budgets'));
    expect(under(result, 'Cost')).toEqual(['Budgets']);
  });
});
