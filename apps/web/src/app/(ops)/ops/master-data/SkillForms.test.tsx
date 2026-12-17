// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import type { CatalogueEditorView } from '@credalent/jobs';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { SkillReviewQueue } from '@/features/ops/components/SkillReviewQueue.tsx';
import { SkillsTable } from '@/features/ops/components/Skills.tsx';
import type { CatalogueSaveResult, DraftModel, SkillRow } from '@/features/ops/domain/catalogueEditor.ts';
import { tablesModel } from '@/features/ops/domain/masterData.ts';
import { proposalRows } from '@/features/ops/domain/skillReview.ts';
import { useCatalogueEditorController } from '@/features/ops/hooks/useCatalogueEditorController.ts';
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

function List({ pending = 0 }: { pending?: number }) {
  return <SkillsTable draft={draft} view={useCatalogueEditorController(draft)} pending={pending} />;
}
function Queue({ rows }: { rows: ReturnType<typeof proposalRows> }) {
  return <SkillReviewQueue view={useSkillReviewController(rows, draft)} />;
}

describe('Scenario: The Skills library lists each skill with its aliases and links', () => {
  it('shows name, key, category, aliases and the number of linked competencies; usage is not yet available', () => {
    show(<List pending={2} />);
    const row = screen.getByRole('row', { name: /Vector search/ });
    const cells = within(row)
      .getAllByRole('cell')
      .map((c) => c.textContent);
    expect(cells.slice(0, 5)).toEqual([
      'Vector searchFinding items by the closeness of their embeddings.',
      'vector_search',
      'Technical',
      'ANN search',
      '2',
    ]);
    expect(within(row).getByText('Not yet available')).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Change state of Vector search' })).toBeTruthy();
    expect(within(row).getByRole('link', { name: 'Edit Vector search' }).getAttribute('href')).toBe(
      '/ops/master-data/skills/vector_search/edit',
    );
  });

  it('links to Add a skill and to the review queue with its count', () => {
    show(<List pending={2} />);
    expect(screen.getByRole('link', { name: 'Add a skill' }).getAttribute('href')).toBe('/ops/master-data/skills/new');
    expect(screen.getByRole('link', { name: 'Review queue (2 waiting)' }).getAttribute('href')).toBe(
      '/ops/master-data/skills/review',
    );
  });
});

const fill = async () => {
  await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Retrieval grading');
  await userEvent.type(screen.getByRole('textbox', { name: 'Key' }), 'retrieval_grading');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'method');
  await userEvent.type(screen.getByRole('textbox', { name: 'What it is' }), 'Scoring retrieved passages.');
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
  it('is a page form: sections as cards, five level rows with their words, one primary button', () => {
    show(<SkillFormClient draft={draft} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Skill',
      'Category, description and levels',
      'Aliases and competencies',
      'Publish',
    ]);
    expect(screen.getAllByRole('button', { name: 'Publish version' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Add as draft' })).toBeTruthy();
    expect((screen.getByLabelText('Key') as HTMLInputElement).readOnly).toBe(false);
  });

  it('publishes a new skill with its aliases and links, then leaves for the list', async () => {
    show(<SkillFormClient draft={draft} />);
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Add an alias' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Alias 1' }), 'Passage grading');
    await userEvent.click(screen.getByRole('button', { name: 'Add a competency' }));
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Competency of link 1' }),
      screen.getByRole('option', { name: 'AI and LLM engineering · Retrieval and evaluation' }),
    );
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Fundamental or supporting, link 1' }),
      'fundamental',
    );
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Importance of link 1' }), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    await waitFor(() => expect(saveSkill).toHaveBeenCalledTimes(1));
    expect(saveSkill.mock.calls[0]?.[0]).toMatchObject({
      version: 4,
      adding: true,
      key: 'retrieval_grading',
      name: 'Retrieval grading',
      category: 'method',
      levels: { 1: 'Level 1 text.', 5: 'Level 5 text.' },
      aliases: [{ alias: 'Passage grading', context: null }],
      links: [{ packKey: null, competency: 'Retrieval and evaluation', importance: 5, role: 'fundamental' }],
      reason: 'Needed for retrieval jobs',
    });
    expect(saveSkill.mock.calls[0]?.[0]).not.toHaveProperty('draft');
    expect(push).toHaveBeenCalledWith('/ops/master-data/skills');
  });

  it('says what is missing and sends nothing: no category, no level, an alias row left empty', async () => {
    show(<SkillFormClient draft={draft} />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Half done');
    await userEvent.type(screen.getByRole('textbox', { name: 'Key' }), 'half_done');
    await userEvent.click(screen.getByRole('button', { name: 'Add an alias' }));
    await userEvent.type(screen.getByLabelText('Reason for this version'), 'A reason that is long enough');
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    expect(await screen.findByText('Choose a category.')).toBeTruthy();
    expect(screen.getByText('Say what this skill is.')).toBeTruthy();
    expect(screen.getAllByText('Describe what this level looks like.')).toHaveLength(5);
    expect(saveSkill).not.toHaveBeenCalled();
  });

  it('"Add a skill" shows "Looks like Vector search" with a reason box when the server finds a duplicate', async () => {
    saveSkill.mockResolvedValueOnce({ ok: false, error: 'duplicate', field: 'name', duplicateOf: 'Vector search' });
    show(<SkillFormClient draft={draft} />);
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    expect(await screen.findByText(/Looks like/)).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Why add it anyway' })).toBeTruthy();
    saveSkill.mockResolvedValueOnce({ ok: true });
    await userEvent.type(screen.getByRole('textbox', { name: 'Why add it anyway' }), 'About the index, not the lookup');
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    await waitFor(() => expect(saveSkill).toHaveBeenCalledTimes(2));
    expect(saveSkill.mock.calls[1]?.[0]).toMatchObject({ duplicateReason: 'About the index, not the lookup' });
  });

  it('a repeated alias is refused under the aliases, and a competency linked twice under the links', async () => {
    saveSkill.mockResolvedValueOnce({ ok: false, error: 'alias_taken', field: 'aliases' });
    show(<SkillFormClient draft={draft} row={vector} />);
    await userEvent.type(screen.getByLabelText('Reason for this version'), 'Another alias added');
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    expect(await screen.findByText(/An alias repeats another alias/)).toBeTruthy();
    saveSkill.mockResolvedValueOnce({ ok: false, error: 'link_twice', field: 'links' });
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    expect(await screen.findByText('A skill links to a competency once. Remove the repeated link.')).toBeTruthy();
  });
});

describe('Scenario: One skill under several competencies', () => {
  it('opens with both links, their importance and their role', () => {
    show(<SkillFormClient draft={draft} row={vector} />);
    expect((screen.getByLabelText('Key') as HTMLInputElement).readOnly).toBe(true);
    expect(screen.getByText('Fixed once saved')).toBeTruthy();
    const first = screen.getByRole('combobox', { name: 'Competency of link 1' }) as HTMLSelectElement;
    const second = screen.getByRole('combobox', { name: 'Competency of link 2' }) as HTMLSelectElement;
    expect(first.selectedOptions[0]?.textContent).toBe('AI and LLM engineering · Retrieval and evaluation');
    expect(second.selectedOptions[0]?.textContent).toBe('AI and LLM engineering · Cost and reliability');
    expect((screen.getByRole('combobox', { name: 'Importance of link 1' }) as HTMLSelectElement).value).toBe('5');
    expect((screen.getByRole('combobox', { name: 'Importance of link 2' }) as HTMLSelectElement).value).toBe('2');
    expect(
      (screen.getByRole('combobox', { name: 'Fundamental or supporting, link 1' }) as HTMLSelectElement).value,
    ).toBe('fundamental');
    expect(
      (screen.getByRole('combobox', { name: 'Fundamental or supporting, link 2' }) as HTMLSelectElement).value,
    ).toBe('supporting');
  });

  it('Add focuses the new alias row and Remove focuses the next one, else the previous, else Add', async () => {
    show(<SkillFormClient draft={draft} row={vector} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add an alias' }));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Alias 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Alias 2' }));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Alias 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove ANN search' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add an alias' }));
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

  it('lists each proposal with its excerpt and nearest skills, and Approve opens the Add skill form on it', () => {
    show(<Queue rows={rows} />);
    expect(screen.getByRole('heading', { name: 'Reranker fine-tuning' })).toBeTruthy();
    expect(screen.getByText('You will fine-tune rerankers for our search.')).toBeTruthy();
    expect(screen.getByText('Retrieval and reranking')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Approve Reranker fine-tuning' }).getAttribute('href')).toBe(
      `/ops/master-data/skills/new?proposal=${proposal.id}`,
    );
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
    expect((within(dialog).getByRole('combobox', { name: 'Merge into' }) as HTMLSelectElement).value).toBe('reranking');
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

  it('the Add skill form opened on a proposal shows its excerpt and offers only "Publish version"', async () => {
    show(
      <SkillFormClient
        draft={draft}
        seed={{ id: proposal.id, name: proposal.name, categoryGuess: 'method', excerpt: proposal.excerpt }}
      />,
    );
    expect(screen.getByText('You will fine-tune rerankers for our search.')).toBeTruthy();
    expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Reranker fine-tuning');
    expect((screen.getByRole('textbox', { name: 'Key' }) as HTMLInputElement).value).toBe('reranker_fine_tuning');
    expect((screen.getByRole('combobox', { name: 'Category' }) as HTMLSelectElement).value).toBe('method');
    expect(screen.queryByRole('button', { name: 'Add as draft' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Publish version' })).toHaveLength(1);
  });
});
