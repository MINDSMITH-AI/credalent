// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { useEffect, useRef } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type DraftRow, type KeptDraft, type SkillTag } from './domain/draft.ts';
import { useCompetencyDraftController } from './hooks/useCompetencyDraftController.ts';
import { CompetencyDraft } from './components/CompetencyDraft.tsx';
import { DescriptionMap } from './components/DescriptionMap.tsx';
import { DraftSummary } from './components/DraftSummary.tsx';

vi.mock('./services/draftCompetencies.ts', () => ({ draftCompetencies: vi.fn() }));
vi.mock('./services/duplicateRubric.ts', () => ({ duplicateRubric: vi.fn() }));
vi.mock('./services/startFromTemplate.ts', () => ({ startFromTemplate: vi.fn() }));
vi.mock('./services/fileSkill.ts', () => ({ fileSkillForReview: vi.fn(async () => undefined) }));

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

// AIV-P1-698 Feature: Add a job review, the rest of artboard 3.2c. The real controller behind the three pieces the page
// draws side by side. Synthetic text only.
const lines = [
  'Ship LLM assistants.',
  'Build evaluation sets.',
  'Run Python services.',
  'Watch cost.',
  'Mentor others.',
];
const names = ['Assistants', 'Evaluation', 'Python services', 'Cost', 'Mentoring'];
const text = lines.join(' ');
const rows: DraftRow[] = names.map((name, i) => ({
  id: `r${i + 1}`,
  removed: false,
  name,
  evidenceExpected: `Shipped work on ${name.toLowerCase()}`,
  weightPercent: 20,
  levelNeeded: 3,
  type: i === 4 ? 'desirable' : 'mandatory',
  origin: 'from_description',
  why: null,
  excerpts: [{ text: lines[i] ?? '', start: 0, end: (lines[i] ?? '').length }],
  pack: null,
}));
const skill = (rowId: string, name: string): SkillTag => ({ rowId, key: name.toLowerCase(), source: 'platform', name });
const kept: KeptDraft = {
  values: { description: text } as KeptDraft['values'],
  rows,
  typed: [],
  industry: null,
  drafted: {
    jobType: 'ai_llm_engineering',
    industry: null,
    leftOutNonSkill: false,
    leftOutLine: null,
    guardNotes: [],
  },
  copiedFrom: null,
};

function Review({ tags = [skill('r1', 'Prompting'), skill('r2', 'Evals'), skill('r3', 'Python')] }) {
  const {
    kept: _kept,
    restore,
    description,
    result,
    skills,
    rubric,
    ...draft
  } = useCompetencyDraftController(
    CATALOGUE_V1,
    tags.map((tag) => ({ key: tag.key ?? tag.name, name: tag.name, names: [tag.name] })),
  );
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    restore(kept);
    // A restored draft has no tags: they are added as the recruiter would.
    for (const tag of tags) skills.onAdd(tag.rowId, tag.name);
  });
  return (
    <>
      <DraftSummary summary={draft.summary} openId={draft.openId} onSelect={draft.onSelect} />
      <DescriptionMap
        loading={false}
        text={description.text}
        citations={description.citations}
        numbers={description.numbers}
        names={Object.fromEntries(draft.rows.map((r) => [r.id, r.name]))}
        leftOut={result.status === 'drafted' ? result : null}
        selected={draft.openId}
        gaps={draft.summary.missing}
        onSelect={draft.onSelect}
      />
      <CompetencyDraft
        {...draft}
        description={description}
        result={result}
        skills={skills}
        earlierJobs={[]}
        templates={[]}
        title="AI Engineer"
        evidence={null}
        skillNames={[]}
        onUseStarters={vi.fn()}
      />
      <output data-testid="rubric">{rubric}</output>
    </>
  );
}

const show = (tags?: SkillTag[]) =>
  render(
    <IntlProvider {...intl}>
      <Review {...(tags && { tags })} />
    </IntlProvider>,
  );
const header = (name: string) => screen.getByRole('button', { name: `Show details of ${name}` });
const openRows = () =>
  screen
    .getAllByRole('button', { name: /^Show details of / })
    .filter((b) => b.getAttribute('aria-expanded') === 'true')
    .map((b) => b.getAttribute('aria-label')?.replace('Show details of ', ''));
const saved = () =>
  JSON.parse(screen.getByTestId('rubric').textContent ?? '[]') as {
    name: string;
    weightPercent: number;
    levelNeeded: number;
    type: string;
  }[];
const ringed = (container: HTMLElement) =>
  [...container.querySelectorAll('mark[data-selected]')].map((m) => m.getAttribute('data-source-id'));

describe('Scenario: The right column is a card with an accordion per competency', () => {
  it('has the heading, hint and Add, and opens one row at a time with level, evidence, Edit and Remove', async () => {
    show();
    expect(screen.getByRole('heading', { name: 'What Credalent took out' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add competency' })).toBeTruthy();
    expect(openRows()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Edit Evaluation' })).toBeNull();
    await userEvent.click(header('Evaluation'));
    expect(screen.getByRole('group', { name: 'Level the job needs, Evaluation' })).toBeTruthy();
    expect(screen.getByText('Shipped work on evaluation')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit Evaluation' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Evaluation' })).toBeTruthy();
    await userEvent.click(header('Cost'));
    expect(openRows()).toEqual(['Cost']);
  });

  it('edits a name, keeps the row open and saves it; opening another row ends the edit', async () => {
    show();
    await userEvent.click(header('Assistants'));
    await userEvent.click(screen.getByRole('button', { name: 'Edit Assistants' }));
    const name = screen.getByRole('textbox', { name: 'Competency name, Assistants' });
    expect(document.activeElement).toBe(name);
    await userEvent.type(name, ' in production');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(saved()[0]?.name).toBe('Assistants in production');
    expect(openRows()).toEqual(['Assistants in production']);
    await userEvent.click(screen.getByRole('button', { name: 'Edit Assistants in production' }));
    await userEvent.click(header('Cost'));
    expect(openRows()).toEqual(['Cost']);
    expect(screen.queryByRole('textbox', { name: /^Competency name/ })).toBeNull();
  });

  it('removes and restores, rebalancing to 100, changes a weight, level and type', async () => {
    show();
    await userEvent.click(header('Cost'));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Cost' }));
    expect(saved().map((c) => [c.name, c.weightPercent])).toEqual([
      ['Assistants', 25],
      ['Evaluation', 25],
      ['Python services', 25],
      ['Mentoring', 25],
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Restore Cost' }));
    expect(saved().map((c) => c.name)).toEqual(names);
    expect(saved().reduce((sum, c) => sum + c.weightPercent, 0)).toBe(100);
    expect(document.activeElement?.textContent).toBe('Cost');

    // The stepper: the other weights share the rest and the total stays 100.
    const before = saved()[0]?.weightPercent ?? 0;
    await userEvent.click(screen.getByRole('button', { name: 'Raise weight of Assistants' }));
    const weights = saved().map((c) => c.weightPercent);
    expect(weights[0]).toBe(before + 5);
    expect(weights.reduce((a, b) => a + b)).toBe(100);

    await userEvent.click(screen.getByRole('button', { name: 'Expert (5 of 5)' }));
    expect(screen.getByText('Expert (5 of 5)')).toBeTruthy();
    expect(saved().find((c) => c.name === 'Cost')?.levelNeeded).toBe(5);

    await userEvent.click(screen.getByRole('button', { name: 'Mandatory, Evaluation. Change to Desirable' }));
    expect(saved()[1]?.type).toBe('desirable');
    expect(saved().map((c) => c.name)).toEqual(names);
  });
});

describe('Scenario: Selecting links the two columns', () => {
  it('a number opens its row and rings its mark; opening another moves the ring', async () => {
    const { container } = show();
    await userEvent.click(screen.getByRole('link', { name: 'Go to competency 2, Evaluation' }));
    expect(openRows()).toEqual(['Evaluation']);
    expect(document.activeElement?.id).toBe('competency-r2');
    expect(ringed(container)).toEqual(['r2']);
    await userEvent.click(header('Cost'));
    expect(ringed(container)).toEqual(['r4']);
    // The ring is never the only sign.
    expect(screen.getByRole('link', { name: 'Go to competency 4, Cost, no skills yet' }).textContent).toBe('4');
    expect(container.querySelector('mark[data-selected]')?.className).toContain('underline');
  });
});

describe('Scenario: A name here opens its competency', () => {
  it('opens the row on a click on its name, as the hint says', async () => {
    const { container } = show();
    expect(screen.getByText('Pick a number in your description, or a name here, to see one.')).toBeTruthy();
    await userEvent.click(container.querySelector('#competency-r4') as HTMLElement);
    expect(openRows()).toEqual(['Cost']);
  });
});

describe('Scenario: The summary strip counts and links', () => {
  it('counts, sizes a block per competency, and a block opens its row', async () => {
    show();
    const summary = screen.getByRole('region', { name: 'Summary' });
    expect(summary.textContent).toContain('5 competencies');
    expect(summary.textContent).toContain('3 skills');
    expect(summary.textContent).toContain('4 mandatory, 1 desirable');
    expect(summary.textContent).toContain('2 competencies missing skills');
    const blocks = within(summary).getAllByRole('button');
    expect(blocks.map((b) => b.closest('li')?.style.flexGrow)).toEqual(['20', '20', '20', '20', '20']);
    expect(blocks[4]?.getAttribute('aria-label')).toBe('5. Mentoring, 20%, Desirable');
    await userEvent.click(blocks[2] as HTMLElement);
    expect(openRows()).toEqual(['Python services']);
    expect(document.activeElement?.id).toBe('competency-r3');
    await userEvent.click(screen.getByRole('button', { name: 'Raise weight of Assistants' }));
    expect(within(summary).getAllByRole('button')[0]?.closest('li')?.style.flexGrow).toBe('25');
  });
});

describe('Scenario: Filter to competencies missing skills', () => {
  it('shows only those, each marked, and the other tab still works', async () => {
    show();
    await userEvent.click(screen.getByRole('radio', { name: 'Missing skills 2' }));
    expect(
      screen
        .getAllByRole('button', { name: /^Show details of / })
        .map((b) => b.ariaLabel ?? b.getAttribute('aria-label')),
    ).toEqual(['Show details of Cost', 'Show details of Mentoring']);
    expect(screen.getAllByText('No skills yet. Add one.').filter((p) => !p.closest('[hidden]'))).toHaveLength(2);
    await userEvent.click(screen.getByRole('radio', { name: 'All 5' }));
    expect(screen.getAllByRole('button', { name: /^Show details of / })).toHaveLength(5);
  });

  it('says nothing is missing when every competency has a skill', async () => {
    show(names.map((name, i) => skill(`r${i + 1}`, name)));
    await userEvent.click(screen.getByRole('radio', { name: 'Missing skills 0' }));
    expect(screen.getByText('Nothing is missing. Every competency has skills.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Show details of / })).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'All 5' }));
    expect(screen.getAllByRole('button', { name: /^Show details of / })).toHaveLength(5);
  });
});

describe('Scenario: Skills and filter keep their place (AIV-P1-698)', () => {
  it('closes the open row for "Missing skills", and keeps a row that gets its first skill', async () => {
    show();
    await userEvent.click(header('Assistants'));
    await userEvent.click(screen.getByRole('radio', { name: 'Missing skills 2' }));
    expect(screen.queryByRole('button', { name: 'Show details of Assistants' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Add a skill to Cost' }));
    await userEvent.type(screen.getByRole('combobox', { name: 'Skill to add to Cost' }), 'Budgets{Enter}');
    expect(openRows()).toEqual(['Cost']);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add a skill to Cost' }));
  });

  it('shows only competencies with no skills after a remove and restore', async () => {
    show();
    await userEvent.click(header('Assistants'));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Assistants' }));
    await userEvent.click(screen.getByRole('button', { name: 'Restore Assistants' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Missing skills 2' }));
    expect(screen.getAllByRole('button', { name: /^Show details of / })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /^Restore / })).toBeNull();
  });
});

describe('Scenario: Keyboard path and accessibility', () => {
  it('reaches the row header by Tab, opens it with Enter and Space, and passes axe', async () => {
    const { container } = show();
    const cost = header('Cost');
    for (let i = 0; i < 80 && document.activeElement !== cost; i++) await userEvent.tab();
    expect(document.activeElement).toBe(cost);
    await userEvent.keyboard('{Enter}');
    expect(openRows()).toEqual(['Cost']);
    await userEvent.keyboard(' ');
    expect(openRows()).toEqual([]);
    await act(async () => {
      await userEvent.keyboard(' ');
    });
    const { violations } = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(violations).toEqual([]);
  });
});
