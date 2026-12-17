import { CatalogueError, ProposalError } from '@credalent/jobs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mergeSkillProposalAction, saveDraftSkillAction } from './editCatalogue.ts';
import { rejectSkillProposalAction } from './skillReview.ts';

// AIV-P1-558: the skills server actions, called directly. Synthetic operators and catalogue text only.
const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const PROPOSAL = '0190d4a2-0000-7000-8000-00000000b001';
const operator = vi.fn<() => Promise<{ userId: string }>>();
const saveCatalogueSkill = vi.fn(async (..._args: unknown[]) => {});
const mergeCatalogueSkillProposal = vi.fn(async (..._args: unknown[]) => {});
const rejectSkillProposal = vi.fn(async (..._args: unknown[]) => {});
const revalidatePath = vi.fn();

vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  saveCatalogueSkill: (...args: unknown[]) => saveCatalogueSkill(...args),
  mergeCatalogueSkillProposal: (...args: unknown[]) => mergeCatalogueSkillProposal(...args),
  rejectSkillProposal: (...args: unknown[]) => rejectSkillProposal(...args),
  operatorName: async () => null,
}));

const skill = {
  version: 4,
  revision: 0,
  adding: true,
  key: 'vector_search',
  name: 'Vector search',
  category: 'technical',
  description: 'Finding items by the closeness of their embeddings.',
  levels: { 1: 'Names it', 2: 'Uses it with help', 3: 'Uses it alone', 4: 'Leads its use', 5: 'Sets the standard' },
  aliases: [{ alias: 'ANN search', context: null }],
  links: [{ packKey: null, competency: 'Retrieval and evaluation', importance: 5, role: 'fundamental' }],
};
const merge = {
  version: 4,
  revision: 0,
  reason: 'The same skill under another name',
  skillKey: 'vector_search',
  proposalId: PROPOSAL,
};
const reject = { id: PROPOSAL, reason: 'A tool of one team, not a skill' };

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: PIA });
});

describe('Skill server actions', () => {
  it('a save goes to the module and the page is reloaded', async () => {
    expect(await saveDraftSkillAction(skill)).toEqual({ ok: true });
    expect(saveCatalogueSkill).toHaveBeenCalledWith(skill);
    expect(revalidatePath).toHaveBeenCalledWith('/ops/master-data', 'layout');
  });

  it('a skill that looks like another comes back as a duplicate naming it', async () => {
    saveCatalogueSkill.mockRejectedValueOnce(
      new CatalogueError('duplicate', { field: 'name', duplicateOf: 'Vector search' }),
    );
    expect(await saveDraftSkillAction({ ...skill, name: 'Vector Search' })).toEqual({
      ok: false,
      error: 'duplicate',
      field: 'name',
      duplicateOf: 'Vector search',
    });
  });

  it('input outside the schema never reaches the module: four levels, a proposal as a draft, a bad importance', async () => {
    const { 4: _four, ...four } = skill.levels;
    expect(await saveDraftSkillAction({ ...skill, levels: four })).toMatchObject({ ok: false, error: 'invalid' });
    // The form never sends this: it has no field to name, so it is a plain failure.
    expect(
      await saveDraftSkillAction({ ...skill, proposalId: PROPOSAL, reason: 'Common in descriptions', draft: true }),
    ).toMatchObject({
      ok: false,
    });
    expect(await saveDraftSkillAction({ ...skill, links: [{ ...skill.links[0], importance: 6 }] })).toMatchObject({
      ok: false,
      error: 'invalid',
      field: 'links',
    });
    expect(saveCatalogueSkill).not.toHaveBeenCalled();
  });

  it('a merge and a reject go to the module with the reason; a proposal decided meanwhile is not_found', async () => {
    expect(await mergeSkillProposalAction(merge)).toEqual({ ok: true });
    expect(mergeCatalogueSkillProposal).toHaveBeenCalledWith(merge);
    expect(await rejectSkillProposalAction(reject)).toEqual({ ok: true });
    expect(rejectSkillProposal).toHaveBeenCalledWith(reject);
    rejectSkillProposal.mockRejectedValueOnce(new ProposalError('not_pending'));
    expect(await rejectSkillProposalAction(reject)).toEqual({ ok: false, error: 'not_found' });
  });

  it('a reason under ten characters is refused before the module', async () => {
    expect(await rejectSkillProposalAction({ ...reject, reason: 'too short' })).toMatchObject({
      ok: false,
      error: 'invalid',
    });
    expect(await mergeSkillProposalAction({ ...merge, reason: 'too short' })).toMatchObject({
      ok: false,
      error: 'invalid',
    });
    expect(rejectSkillProposal).not.toHaveBeenCalled();
    expect(mergeCatalogueSkillProposal).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `await platformOperator()` from saveDraftSkillAction -> this test failed
  // SAFETY: mutation check: removed `await platformOperator()` from rejectSkillProposalAction -> this test failed
  it('Scenario: Workspace users cannot edit platform skills: a non-operator gets 403 and nothing changes', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    for (const action of [
      () => saveDraftSkillAction(skill),
      () => mergeSkillProposalAction(merge),
      () => rejectSkillProposalAction(reject),
    ])
      await expect(action()).rejects.toThrow('403');
    expect(saveCatalogueSkill).not.toHaveBeenCalled();
    expect(mergeCatalogueSkillProposal).not.toHaveBeenCalled();
    expect(rejectSkillProposal).not.toHaveBeenCalled();
  });
});
