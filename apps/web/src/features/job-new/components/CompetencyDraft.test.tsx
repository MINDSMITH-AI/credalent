// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '@credalent/ui/testing';
import axe from 'axe-core';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DraftResult, DraftRow } from '../domain/draft.ts';
import { CompetencyDraft } from './CompetencyDraft.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const drafted = (over: Partial<Extract<DraftResult, { status: 'drafted' }>>): DraftResult => ({
  status: 'drafted',
  competencies: [],
  leftOutNonSkill: false,
  leftOutLine: null,
  guardNotes: [],
  jobType: 'product_management',
  industry: null,
  ...over,
});

const show = (result: DraftResult, over: Partial<ComponentProps<typeof CompetencyDraft>> = {}) =>
  render(
    <IntlProvider {...intl}>
      <CompetencyDraft
        result={result}
        rows={[]}
        description={{ numbers: {}, citations: [] }}
        editingId={null}
        openId={null}
        focusId={null}
        reading={false}
        summary={{ missing: [] }}
        removedId={null}
        drafting={false}
        title="Product Owner"
        evidence={null}
        errors={{}}
        industry={null}
        packs={[]}
        more={[]}
        refusedId={null}
        onIndustry={vi.fn()}
        industriesOpen={false}
        onToggleIndustries={vi.fn()}
        earlierJobs={[]}
        onDuplicate={vi.fn()}
        templates={[]}
        onTemplate={vi.fn()}
        copying={null}
        onConfirmCopy={vi.fn()}
        onCancelCopy={vi.fn()}
        total={0}
        totalRefused={false}
        balancing={null}
        skills={{ forRow: () => [], onAdd: vi.fn(), onRemove: vi.fn(), onPick: vi.fn(), forReview: 0 }}
        skillNames={[]}
        onBalance={vi.fn()}
        onConfirmBalance={vi.fn()}
        onCancelBalance={vi.fn()}
        industryKept={null}
        redraftNotice={null}
        onUndoIndustry={vi.fn()}
        onAddFromPack={vi.fn()}
        emptyRubric={false}
        onAdd={vi.fn()}
        onUseStarters={vi.fn()}
        onEdit={vi.fn()}
        onDone={vi.fn()}
        onChange={vi.fn()}
        onTouch={vi.fn()}
        rebalanced={false}
        onRemove={vi.fn()}
        onRestore={vi.fn()}
        onStep={vi.fn()}
        onOpen={vi.fn()}
        onSelect={vi.fn()}
        {...over}
      />
    </IntlProvider>,
  );

describe('Feature: The fairness guard says what it changed (AIV-P1-484)', () => {
  // AIV-P1-697: the lines left out are listed under "Your description" (DescriptionMap.test.tsx); a rename stays here.
  it('names a renamed item beside the competencies, and leaves the left-out lines to "Your description"', () => {
    show(
      drafted({
        leftOutNonSkill: true,
        guardNotes: [
          { kind: 'renamed', from: 'GCC payments experience', to: 'GCC payments' },
          { kind: 'left_out', line: '5+ years experience.', reason: 'years' },
        ],
      }),
    );
    expect(
      screen.getByText(
        'Renamed “GCC payments experience” to “GCC payments”, so it is judged on work shown, not time spent.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Left out:/)).toBeNull();
  });
});

describe('Feature: A redraft says what changed (AIV-P1-485)', () => {
  it('shows the counts and the names added, removed and renamed', () => {
    show(drafted({}), {
      redraftNotice: { was: 10, now: 9, added: ['Roadmap'], removed: ['SLOs'], renamed: [{ from: 'A', to: 'B' }] },
    });
    expect(screen.getByText('This draft has 9 competencies (was 10).')).toBeTruthy();
    expect(screen.getByText('Added: Roadmap.')).toBeTruthy();
    expect(screen.getByText('Removed: SLOs.')).toBeTruthy();
    expect(screen.getByText('Renamed “A” to “B”.')).toBeTruthy();
  });
});

// AIV-P1-559: "Role template starts a job": the draft is filled in, and the page says nothing is approved yet.
describe('Scenario: A job template starts the draft (AIV-P1-559)', () => {
  const templates = [{ value: '0190d4a2-0000-7000-8000-00000000f559', label: 'Applied AI engineer, Senior' }];

  it('offers no template choice for a workspace with none', () => {
    show({ status: 'idle' });
    expect(screen.queryByLabelText('Start from a job template')).toBeNull();
  });

  it('picks a template and asks for its competencies, with the template as the source', async () => {
    const onTemplate = vi.fn();
    show({ status: 'idle' }, { templates, onTemplate });
    await chooseOption(userEvent, screen.getByLabelText('Start from a job template'), templates[0]?.value ?? '');
    await userEvent.click(screen.getByRole('button', { name: 'Use its competencies' }));
    expect(onTemplate).toHaveBeenCalledWith(templates[0]?.value, 'Applied AI engineer, Senior');
  });

  it('Scenario: Drafting fails cleanly: says skills could not be found, only when they could not (AIV-P1-688)', () => {
    const message = 'Skills could not be found. Add them by hand or try again.';
    const { unmount } = show(drafted({ skillsUnavailable: true }));
    expect(screen.getByText(message)).toBeTruthy();
    unmount();
    show(drafted({}));
    expect(screen.queryByText(message)).toBeNull();
  });

  it('says what was filled in, what was left out, and that a person approves', () => {
    show({ status: 'copied', from: 'Applied AI engineer, Senior', template: true, skipped: 1 });
    expect(
      screen.getByText(
        'Competencies filled in from the template Applied AI engineer, Senior. 1 competency is no longer in the catalogue and was left out. Review them: nothing is approved until a person approves it.',
      ),
    ).toBeTruthy();
  });
});

const row = (over: Partial<DraftRow>): DraftRow => ({
  id: 'r1',
  removed: false,
  name: 'Arabic and bilingual NLP',
  evidenceExpected: 'Work on Arabic text',
  weightPercent: 20,
  levelNeeded: 3,
  type: 'desirable',
  origin: 'suggested_by_aivera',
  why: 'The description lists no language requirement.',
  excerpts: [{ text: 'answers merchants in Arabic', start: 0, end: 27 }],
  pack: null,
  ...over,
});

// AIV-P1-009, AIV-P1-289: a suggestion starts unticked, and explains itself only when asked.
describe('Feature: Suggested and removed rows', () => {
  it('folds an unticked suggestion to one line, with Add, its reason and cited line behind "Why suggested?"', async () => {
    const onRestore = vi.fn();
    show(drafted({}), { rows: [row({ removed: true })], onRestore });
    expect(screen.queryByRole('list', { name: 'Suggested competencies' })).toBeNull();
    const line = screen.getByRole('button', { name: /1 competency not in your description/ });
    expect(line.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(line);
    const list = screen.getByRole('list', { name: 'Suggested competencies' });
    expect(list.textContent).toContain('Suggested by Credalent');
    const details = screen.getByText('Why suggested?').closest('details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain('The description lists no language requirement.');
    expect(details.querySelector('mark')?.textContent).toContain('answers merchants in Arabic');
    await userEvent.click(screen.getByRole('button', { name: 'Add Arabic and bilingual NLP' }));
    expect(onRestore).toHaveBeenCalledWith('r1');
  });

  it('names a removed competency of the description and restores it', async () => {
    const onRestore = vi.fn();
    const gone = row({ removed: true, origin: 'from_description', why: null, name: 'Python services' });
    show(drafted({}), { rows: [gone], removedId: 'r1', onRestore });
    expect(screen.getAllByText('Python services removed from this scoring guide.').length).toBeGreaterThan(0);
    const restore = screen.getByRole('button', { name: 'Restore Python services' });
    // It takes the focus the Remove button had.
    expect(document.activeElement).toBe(restore);
    await userEvent.click(restore);
    expect(onRestore).toHaveBeenCalledWith('r1');
  });

  it('an open kept row offers Edit and Remove', async () => {
    const onEdit = vi.fn();
    const onRemove = vi.fn();
    const kept = row({ origin: 'from_description', why: null });
    show(drafted({}), { rows: [kept], openId: 'r1', total: 100, onEdit, onRemove });
    await userEvent.click(screen.getByRole('button', { name: 'Edit Arabic and bilingual NLP' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Arabic and bilingual NLP' }));
    expect([onEdit.mock.calls[0]?.[0], onRemove.mock.calls[0]?.[0]]).toEqual(['r1', 'r1']);
  });
});

// An added kit competency stays restorable after the industry changes (AIV-P1-698).
describe('Scenario: A removed competency of a kit no longer chosen can be restored', () => {
  it('stays in the list with Restore', async () => {
    const onRestore = vi.fn();
    const gone = row({ removed: true, origin: 'domain_pack', why: null, pack: { key: 'healthcare', version: 1 } });
    show(drafted({}), { rows: [gone], industry: null, onRestore });
    await userEvent.click(screen.getByRole('button', { name: 'Restore Arabic and bilingual NLP' }));
    expect(onRestore).toHaveBeenCalledWith('r1');
  });
});

describe('Scenario: Every suggestion was added (AIV-P1-698)', () => {
  it('does not read as if none had been found', async () => {
    show(drafted({}), { rows: [row({ removed: false })] });
    await userEvent.click(screen.getByRole('button', { name: /Nothing more to suggest/ }));
    expect(screen.queryByText(/Missing from your description/)).toBeNull();
    expect(screen.queryByText('Nothing obvious is missing from your description.')).toBeNull();
    cleanup();
    show(drafted({}));
    await userEvent.click(screen.getByRole('button', { name: /Nothing more to suggest/ }));
    expect(screen.getByText('Nothing obvious is missing from your description.')).toBeTruthy();
  });
});

describe('Scenario: Regional knowledge is never mandatory (AIV-P2-137)', () => {
  it('the refused row says why at its type', () => {
    const named = row({ origin: 'added_by_recruiter', why: null, name: 'Aani instant payments' });
    show(drafted({}), { rows: [named], editingId: 'r1', refusedId: 'r1' });
    expect(screen.getByText('Regional knowledge is shown through evidence, so it can only be desirable.')).toBeTruthy();
  });
});

describe('Feature: Drafting says why it could not', () => {
  it.each([
    [
      'budget',
      'This workspace has used today’s AI allowance. You can add competencies yourself, or draft them tomorrow.',
    ],
    ['failed', 'Credalent could not draft competencies. You can try again or add them yourself.'],
  ] as const)('%s shows an alert and leaves "Add competency"', (status, words) => {
    show({ status });
    expect(screen.getByRole('alert').textContent).toBe(words);
    expect(screen.getByRole('button', { name: 'Add competency' })).toBeTruthy();
  });
});

describe('Feature: The recruiter chooses the industry (AIV-P1-064)', () => {
  it('with none detected, offers the industries as one radio group and reports the choice', async () => {
    const onIndustry = vi.fn();
    const packs = [{ key: 'healthcare', label: 'Healthcare', deprecated: false }];
    show(drafted({}), { packs, industriesOpen: true, onIndustry });
    expect(screen.getByRole('button', { name: 'Add industry competencies' })).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'Healthcare' }));
    expect(onIndustry).toHaveBeenCalledWith('healthcare');
  });

  it('a chosen industry that was not detected is said so', () => {
    show(drafted({}), {
      packs: [{ key: 'healthcare', label: 'Healthcare', deprecated: false }],
      industry: 'healthcare',
    });
    expect(screen.getByText('You chose Healthcare for this job.')).toBeTruthy();
  });
});

describe('Scenario: Loading state while the draft runs (AIV-P1-698)', () => {
  it('hides the list, without unmounting it, while a description is being read', () => {
    const { container } = show(drafted({}), {
      rows: [row({ origin: 'from_description', why: null })],
      reading: true,
      drafting: true,
    });
    expect(container.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByRole('button', { name: /^Show details of / })).toBeNull();
    expect(container.querySelector('#competency-r1')).not.toBeNull();
  });
});

// The end-to-end journey runs axe on the review state; the failure state is checked here.
describe('Scenario: The failed draft is accessible (AIV-P1-698)', () => {
  it('shows the alert and Add competency with no axe violation', async () => {
    const { container } = show({ status: 'failed' });
    expect(screen.getByRole('alert')).toBeTruthy();
    const { violations } = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(violations).toEqual([]);
  });
});
