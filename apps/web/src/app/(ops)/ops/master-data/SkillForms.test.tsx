// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import type { CatalogueEditorView } from '@credalent/jobs';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption, nativeSelect } from '@credalent/ui/testing';
import type { ReactNode } from 'react';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { SkillReviewQueue } from '@/features/ops/components/SkillReviewQueue.tsx';
import { SkillsList } from '@/features/ops/components/MasterDataLists.tsx';
import type { CatalogueSaveResult, DraftModel, SkillRow } from '@/features/ops/domain/catalogueEditor.ts';
import { tablesModel } from '@/features/ops/domain/masterData.ts';
import { proposalRows, queuePage } from '@/features/ops/domain/skillReview.ts';
import { useCatalogueEditorController } from '@/features/ops/hooks/useCatalogueEditorController.ts';
import { useMasterListController } from '@/features/ops/hooks/useMasterListController.ts';
import { useSkillReviewController } from '@/features/ops/hooks/useSkillReviewController.ts';
import { SkillFormClient } from './RecordFormClients.tsx';

// AIV-P1-558: the Skills library, the skill page form and the review queue. Synthetic catalogue text only.
const push = vi.fn();
const saveSkill = vi.fn<(input: unknown) => Promise<CatalogueSaveResult>>();
const mergeProposal = vi.fn<(input: unknown) => Promise<CatalogueSaveResult>>();
const rejectProposal = vi.fn<(input: unknown) => Promise<CatalogueSaveResult>>();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock('@/features/ops/services/editCatalogue.ts', () => ({
  saveDraftSkillAction: (input: unknown) => saveSkill(input),
  mergeSkillProposalAction: (input: unknown) => mergeProposal(input),
  setEntryStateAction: vi.fn(),
}));
vi.mock('@/features/ops/services/skillReview.ts', () => ({
  rejectSkillProposalAction: (input: unknown) => rejectProposal(input),
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  for (const mock of [push, saveSkill, mergeProposal, rejectProposal]) mock.mockReset();
  for (const mock of [saveSkill, mergeProposal, rejectProposal]) mock.mockResolvedValue({ ok: true });
});
afterEach(cleanup);
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

const LEVELS = {
  1: 'Names it.',
  2: 'Uses it with help.',
  3: 'Uses it alone.',
  4: 'Leads its use.',
  5: 'Sets the standard.',
};
const vector: SkillRow = {
  key: 'vector_search',
  name: 'Vector search',
  category: 'technical',
  description: 'Finding items by the closeness of their embeddings.',
  levels: LEVELS,
  aliases: [{ alias: 'ANN search', context: null }],
  links: [
    { packKey: null, competency: 'Retrieval and evaluation', importance: 5, role: 'fundamental' },
    { packKey: null, competency: 'Cost and reliability', importance: 2, role: 'supporting' },
  ],
  status: 'live',
};
const reranking: SkillRow = {
  ...vector,
  key: 'reranking',
  name: 'Retrieval and reranking',
  aliases: [],
  links: [],
  status: 'live',
};
const base = tablesModel({
  published: { ...CATALOGUE_V1, version: 4 } as CatalogueEditorView['published'],
  draft: null,
});
const draft: DraftModel = {
  ...base,
  packs: [],
  skillEntries: [vector, reranking],
  usage: null,
};

function List() {
  const list = useMasterListController(
    draft.skillEntries,
    (r) => `${r.name} ${r.key}`,
    (r) => r.category,
  );
  return <SkillsList view={useCatalogueEditorController(draft)} list={list} />;
}
function Queue({ rows }: { rows: ReturnType<typeof proposalRows> }) {
  return <SkillReviewQueue view={useSkillReviewController(rows, draft)} />;
}

describe('Scenario: A proposal waits in the review queue (AIV-P2-248)', () => {
  it('draws "Reject", "Merge", then "Approve", on screen and for Tab', async () => {
    const proposal = { id: 'p1', name: 'Passage grading', excerpt: null, nearest: [], categoryGuess: null };
    show(<Queue rows={[{ ...proposal, proposedAt: new Date('2026-12-20T06:00:00Z') }] as never} />);
    const row = screen.getByRole('row', { name: /Passage grading/ });
    const reject = within(row).getByRole('button', { name: 'Reject Passage grading' });
    const merge = within(row).getByRole('button', { name: 'Merge Passage grading' });
    const approve = within(row).getByRole('link', { name: 'Approve Passage grading' });
    reject.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(merge);
    await userEvent.tab();
    expect(document.activeElement).toBe(approve);
  });
});

describe('Scenario: The Skills library lists each skill (AIV-P1-558, AIV-P1-683)', () => {
  it('shows name, category, key and status, with Edit and the ⋯ menu', () => {
    show(<List />);
    const row = screen.getByRole('row', { name: /Vector search/ });
    const cells = within(row)
      .getAllByRole('cell')
      .map((c) => c.textContent);
    expect(cells.slice(0, 4)).toEqual(['Vector search', 'Technical', 'vector_search', 'Live']);
    expect(within(row).getByRole('button', { name: 'More actions for Vector search' })).toBeTruthy();
    expect(within(row).getByRole('link', { name: 'Edit Vector search' }).getAttribute('href')).toBe(
      '/ops/master-data/skills/vector_search/edit',
    );
  });

  it('filters by category, and says when nothing matches', async () => {
    show(<List />);
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Category' }), 'method');
    expect(screen.getByText('No skills match.')).toBeTruthy();
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Category' }), '');
    expect(screen.getByText('1–2 of 2')).toBeTruthy();
  });
});

const fill = async () => {
  // A new key follows the name.
  await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Retrieval grading');
  await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Category' }), 'method');
  await userEvent.type(screen.getByRole('textbox', { name: 'Description' }), 'Scoring retrieved passages.');
  for (const [level, word] of [
    [1, 'Foundation (1 of 5)'],
    [2, 'Developing (2 of 5)'],
    [3, 'Proficient (3 of 5)'],
    [4, 'Advanced (4 of 5)'],
    [5, 'Expert (5 of 5)'],
  ] as const)
    await userEvent.type(screen.getByRole('textbox', { name: word }), `Level ${level} text.`);
  await userEvent.type(screen.getByLabelText('Reason for this version'), 'Needed for retrieval jobs');
};

describe('Scenario: A skill has a canonical identity', () => {
  it('is a page form: cards, the five levels as a table with their words, one primary button', () => {
    show(<SkillFormClient draft={draft} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Skill details',
      'Proficiency levels',
      'Linked competencies',
    ]);
    const levels = screen.getByRole('table', { name: 'Proficiency levels' });
    expect(
      within(levels)
        .getAllByRole('row')
        .map((r) => within(r).queryAllByRole('cell')[1]?.textContent),
    ).toEqual([undefined, 'Foundation', 'Developing', 'Proficient', 'Advanced', 'Expert']);
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect((screen.getByLabelText('Key') as HTMLInputElement).readOnly).toBe(false);
  });

  it('publishes a new skill with its aliases and no links, then leaves for the list', async () => {
    show(<SkillFormClient draft={draft} />);
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Add alias' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'New alias' }), 'Passage grading{Enter}');
    expect(screen.getByRole('button', { name: 'Remove Passage grading' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveSkill).toHaveBeenCalledTimes(1));
    expect(saveSkill.mock.calls[0]?.[0]).toMatchObject({
      version: 4,
      adding: true,
      key: 'retrieval_grading',
      name: 'Retrieval grading',
      category: 'method',
      levels: { 1: 'Level 1 text.', 5: 'Level 5 text.' },
      aliases: [{ alias: 'Passage grading', context: null }],
      links: [],
      reason: 'Needed for retrieval jobs',
    });
    expect(saveSkill.mock.calls[0]?.[0]).not.toHaveProperty('draft');
    expect(push).toHaveBeenCalledWith('/ops/master-data/skills');
    // AIV-P2-236: the list is still loading, so the form is still here: a second press sends nothing.
    const saving = screen.getByRole<HTMLButtonElement>('button', { name: 'Saving…' });
    expect(saving.disabled).toBe(true);
    await userEvent.click(saving);
    expect(saveSkill).toHaveBeenCalledTimes(1);
  });

  it('can be saved again after a refusal or a failure', async () => {
    saveSkill.mockResolvedValueOnce({ ok: false, error: 'stale' }).mockRejectedValueOnce(new Error('offline'));
    show(<SkillFormClient draft={draft} />);
    await fill();
    for (const calls of [1, 2, 3]) {
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(saveSkill).toHaveBeenCalledTimes(calls));
    }
  });

  it('centres an empty reason, the only mistake, so it and its message clear the bottom bar (AIV-P2-236)', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function (options) {
      scrolled(this, options);
    };
    show(<SkillFormClient draft={draft} />);
    await fill();
    const reason = screen.getByLabelText('Reason for this version');
    await userEvent.clear(reason);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(document.activeElement).toBe(reason);
    expect(scrolled).toHaveBeenCalledWith(reason, { block: 'center' });
  });

  it('asks for the name of a skill, not of a competency (AIV-P2-236)', async () => {
    show(<SkillFormClient draft={draft} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Add a name for this skill.')).toBeTruthy();
    expect(screen.queryByText('Add a name for this competency.')).toBeNull();
  });

  it('says what is missing and sends nothing: no category, no description, no level', async () => {
    show(<SkillFormClient draft={draft} />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Half done');
    await userEvent.type(screen.getByLabelText('Reason for this version'), 'A reason that is long enough');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Choose a category.')).toBeTruthy();
    expect(screen.getByText('Say what this skill is.')).toBeTruthy();
    expect(screen.getAllByText('Describe what this level looks like.')).toHaveLength(5);
    expect(saveSkill).not.toHaveBeenCalled();
  });

  it('"Add a skill" shows "Looks like Vector search" with a reason box when the server finds a duplicate', async () => {
    saveSkill.mockResolvedValueOnce({ ok: false, error: 'duplicate', field: 'name', duplicateOf: 'Vector search' });
    show(<SkillFormClient draft={draft} />);
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Looks like/)).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Why add it anyway' })).toBeTruthy();
    saveSkill.mockResolvedValueOnce({ ok: true });
    await userEvent.type(screen.getByRole('textbox', { name: 'Why add it anyway' }), 'About the index, not the lookup');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveSkill).toHaveBeenCalledTimes(2));
    expect(saveSkill.mock.calls[1]?.[0]).toMatchObject({ duplicateReason: 'About the index, not the lookup' });
  });

  it('a repeated alias is refused under the aliases', async () => {
    saveSkill.mockResolvedValueOnce({ ok: false, error: 'alias_taken', field: 'aliases' });
    show(<SkillFormClient draft={draft} row={vector} />);
    await userEvent.type(screen.getByLabelText('Reason for this version'), 'Another alias added');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/An alias repeats another alias/)).toBeTruthy();
  });
});

describe('Scenario: One skill under several competencies', () => {
  it('shows its competencies read-only, with the way to manage them, and sends them back unchanged', async () => {
    show(<SkillFormClient draft={draft} row={vector} />);
    expect((screen.getByLabelText('Key') as HTMLInputElement).readOnly).toBe(true);
    expect(screen.getByText('Fixed once saved')).toBeTruthy();
    expect(screen.getByText('Retrieval and evaluation')).toBeTruthy();
    expect(screen.getByText('Cost and reliability')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Manage links in Competencies' }).getAttribute('href')).toBe(
      '/ops/master-data/competencies',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remove ANN search' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add alias' }));
    await userEvent.type(screen.getByLabelText('Reason for this version'), 'One alias was wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveSkill).toHaveBeenCalledOnce());
    expect(saveSkill.mock.calls[0]?.[0]).toMatchObject({ aliases: [], links: vector.links });
  });
});

describe('Scenario: AI proposals wait for an operator', () => {
  const proposal = {
    id: '0190d4a2-0000-7000-8000-00000000b001',
    name: 'Reranker fine-tuning',
    categoryGuess: 'method' as const,
    excerpt: 'You will fine-tune rerankers for our search.',
    nearest: [{ key: 'reranking', name: 'Retrieval and reranking' }],
    status: 'pending' as const,
    source: 'job_description' as const,
    proposedAt: new Date('2026-12-17T09:00:00Z'),
    decidedAt: null,
    decidedReason: null,
    decidedSkill: null,
  };
  const rows = proposalRows([proposal]);

  it('lists each proposal as a table row: excerpt, similar skills, guess and date, with three icon decisions', () => {
    show(<Queue rows={rows} />);
    const row = screen.getByRole('row', { name: /Reranker fine-tuning/ });
    expect(
      within(row)
        .getAllByRole('cell')
        .slice(0, 5)
        .map((c) => c.textContent),
    ).toEqual([
      'Reranker fine-tuning',
      'You will fine-tune rerankers for our search.',
      'Retrieval and reranking',
      'Method',
      '17 December 2026',
    ]);
    expect(within(row).getByRole('link', { name: 'Approve Reranker fine-tuning' }).getAttribute('href')).toBe(
      `/ops/master-data/skills/new?proposal=${proposal.id}`,
    );
    expect(within(row).getByRole('button', { name: 'Merge Reranker fine-tuning' })).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Reject Reranker fine-tuning' })).toBeTruthy();
    expect(screen.getByText('1–1 of 1')).toBeTruthy();
  });

  it('shows 10 a page, and the next page holds the rest', async () => {
    const many = proposalRows(
      Array.from({ length: 11 }, (_, i) => ({ ...proposal, id: `p${i}`, name: `Proposed skill ${i + 1}` })),
    );
    show(<Queue rows={many} />);
    expect(screen.getByText('1–10 of 11')).toBeTruthy();
    // An end step is disabled, never hidden.
    expect(screen.getByRole('button', { name: 'Previous page' }).hasAttribute('disabled')).toBe(true);
    expect(screen.queryByRole('row', { name: /Proposed skill 11/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('11–11 of 11')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next page' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.getByRole('row', { name: /Proposed skill 11/ })).toBeTruthy();
    // Rejecting the last page's only row shows the page before, never an empty page.
    expect(queuePage(many.slice(0, 10), 1)).toMatchObject({ page: 0, from: 1, to: 10 });
  });

  it('says what a proposal lacks, with no axe violation', async () => {
    const bare = proposalRows([{ ...proposal, categoryGuess: null, excerpt: null, nearest: [] }]);
    const { container } = show(<Queue rows={bare} />);
    const cells = within(screen.getByRole('row', { name: /Reranker fine-tuning/ }))
      .getAllByRole('cell')
      .map((c) => c.textContent);
    expect(cells.slice(1, 4)).toEqual(['Not kept', 'None is near', 'No guess']);
    const found = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(found.violations.map((v) => v.id)).toEqual([]);
  });

  it('an empty queue says so', () => {
    show(<Queue rows={[]} />);
    expect(screen.getByText('No proposed skills are waiting.')).toBeTruthy();
  });

  it('Reject needs a reason of at least 10 characters, then goes with it', async () => {
    show(<Queue rows={rows} />);
    await userEvent.click(screen.getByRole('button', { name: 'Reject Reranker fine-tuning' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'too short');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('Write a reason of at least 10 characters.')).toBeTruthy();
    expect(rejectProposal).not.toHaveBeenCalled();
    await userEvent.clear(within(dialog).getByRole('textbox', { name: 'Reason' }));
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'A tool of one team, not a skill');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() =>
      expect(rejectProposal).toHaveBeenCalledWith({ id: proposal.id, reason: 'A tool of one team, not a skill' }),
    );
  });

  it('Merge starts on the nearest skill, names the version the page showed and needs a reason', async () => {
    show(<Queue rows={rows} />);
    await userEvent.click(screen.getByRole('button', { name: 'Merge Reranker fine-tuning' }));
    const dialog = screen.getByRole('dialog');
    expect(nativeSelect(within(dialog).getByRole('combobox', { name: 'Merge into' })).value).toBe('reranking');
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'The same skill under another name');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Merge' }));
    await waitFor(() =>
      expect(mergeProposal).toHaveBeenCalledWith({
        version: 4,
        revision: 0,
        proposalId: proposal.id,
        skillKey: 'reranking',
        reason: 'The same skill under another name',
      }),
    );
  });

  it('a proposal decided meanwhile is told so in the dialog', async () => {
    rejectProposal.mockResolvedValueOnce({ ok: false, error: 'not_found' });
    show(<Queue rows={rows} />);
    await userEvent.click(screen.getByRole('button', { name: 'Reject Reranker fine-tuning' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'A tool of one team, not a skill');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText(/gone or already decided/)).toBeTruthy();
  });

  it('the Add skill form opened on a proposal shows its excerpt and offers the one Save', async () => {
    show(
      <SkillFormClient
        draft={draft}
        seed={{ id: proposal.id, name: proposal.name, categoryGuess: 'method', excerpt: proposal.excerpt }}
      />,
    );
    expect(screen.getByText('You will fine-tune rerankers for our search.')).toBeTruthy();
    expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Reranker fine-tuning');
    expect((screen.getByRole('textbox', { name: 'Key' }) as HTMLInputElement).value).toBe('reranker_fine_tuning');
    expect(nativeSelect(screen.getByRole('combobox', { name: 'Category' })).value).toBe('method');
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1);
  });
});
