// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RubricEditorView } from '../domain/rubric.ts';
import { Rubric, type RubricState } from './Rubric.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const show = (state: RubricState, props: Partial<Parameters<typeof Rubric>[0]> = {}) =>
  render(
    <IntlProvider {...intl}>
      <Rubric state={state} {...props} />
    </IntlProvider>,
  );

// A recruiter's edit mode, not started: the summary says what an edit makes (AIV-P1-508).
const editor = (more: Partial<RubricEditorView> = {}): RubricEditorView => ({
  editing: false,
  competencies: [],
  successStatement: '',
  total: 100,
  canSave: true,
  pending: false,
  dirty: false,
  status: 'idle',
  onStart: vi.fn(),
  onCancel: vi.fn(),
  onChange: vi.fn(),
  onAdd: vi.fn(),
  onRemove: vi.fn(),
  onSuccessStatement: vi.fn(),
  onSave: vi.fn(),
  ...more,
});

describe('Scenario: Loading and error', () => {
  it('a slow request shows a skeleton and announces it', () => {
    const { container } = show({ status: 'loading' });
    expect(screen.getByRole('status').textContent).toBe('Loading the scoring guide…');
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
  });

  it('the scoring guide request fails: "We could not load this scoring guide. Try again." and a retry', async () => {
    const onRetry = vi.fn();
    show({ status: 'error', onRetry });
    expect(screen.getByRole('alert').textContent).toBe('Not loaded. We could not load this scoring guide. Try again.');
    // No half-drawn weights.
    expect(screen.queryByText(/Weights total/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe('A job with no scoring guide', () => {
  it('says so, with no weights total', () => {
    show({
      status: 'ready',
      rubric: {
        shown: null,
        history: [],
        edit: null,
        review: null,
        approvable: null,
        approvedCompetencies: 0,
        guides: {},
      },
    });
    expect(screen.getByText('No scoring guide yet.')).toBeTruthy();
    expect(screen.queryByText(/Weights total/)).toBeNull();
  });
});

// AIV-P1-165: "Levels and Mandatory are explained where they appear", "Scoring definitions are behind a toggle".
describe('A rubric read on its page', () => {
  const rubric = {
    shown: {
      version: 1,
      successStatement: '',
      competencies: [
        {
          name: 'Cost and reliability',
          evidenceExpected: 'Numbers on latency and cost',
          weightPercent: 100,
          levelNeeded: 2,
          type: 'mandatory' as const,
          origin: 'from_description' as const,
        },
      ],
    },
    history: [],
    edit: null,
    review: null,
    approvable: null,
    approvedCompetencies: 0,
    guides: {},
  };

  it('each level has its one-line meaning beside it', () => {
    show({ status: 'ready', rubric });
    expect(screen.getByText('Developing (2 of 5)')).toBeTruthy();
    expect(screen.getByText('Does routine tasks alone.')).toBeTruthy();
  });

  // AIV-P1-508: the R-Rubric artboard's summary and "What the job needs" rows.
  it('draws the summary and each competency with Mandatory, its weight, and its details behind a toggle', async () => {
    show({ status: 'ready', rubric });
    expect(screen.getByRole('heading', { name: '1 competency' })).toBeTruthy();
    expect(screen.getByText('1 mandatory · weights total 100%')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Version 1' })).toBeTruthy();
    // Said to the recruiter who edits, not to a reader.
    expect(screen.queryByText(/^Editing a weight creates version/)).toBeNull();
    expect(screen.queryByText('Optional review before you approve')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Hiring owner: not assigned' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'What the job needs' })).toBeTruthy();
    expect(screen.getByText('Mandatory')).toBeTruthy();
    expect(screen.getByText('100%')).toBeTruthy();
    const toggle = screen.getByRole('button', { name: 'Show details for Cost and reliability' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    for (const text of ['Target level', 'Counts as evidence', 'Does not count'])
      expect(screen.getByRole('heading', { name: text })).toBeTruthy();
    expect(screen.getByText('Numbers on latency and cost')).toBeTruthy();
    expect(screen.getByText('Years of experience, certificates alone, tool lists.')).toBeTruthy();
  });

  it('marks a competency Credalent suggested and the recruiter accepted', () => {
    const own = rubric.shown.competencies[0] as (typeof rubric.shown.competencies)[number];
    show({
      status: 'ready',
      rubric: {
        ...rubric,
        shown: { ...rubric.shown, competencies: [{ ...own, origin: 'suggested_by_aivera' as const }] },
      },
    });
    expect(screen.getByText('Suggested by Credalent, accepted')).toBeTruthy();
  });

  it('the scoring definitions are collapsed under "Show scoring definitions"', async () => {
    show({ status: 'ready', rubric });
    const toggle = screen.getByText('Show scoring definitions');
    const details = toggle.closest('details');
    expect(details?.open).toBe(false);
    expect(details?.textContent).toContain('Stated, with nothing to inspect. Counts as zero.');
    await userEvent.click(toggle);
    expect(details?.open).toBe(true);
  });
});

const competency = (name: string) => ({
  name,
  evidenceExpected: 'Evidence',
  weightPercent: 50,
  levelNeeded: 3,
  type: 'mandatory' as const,
  origin: 'added_by_recruiter' as const,
});

// One line of the approval history.
const line = (version: number, status: 'approved' | 'draft') => ({
  version,
  status,
  approved: status === 'approved' ? { by: 'Head of Engineering', at: new Date('2026-12-08T09:00:00Z') } : null,
  note: null,
  returnNote: null,
});

// AIV-P1-389: "Rubric versions", "One heading".
describe('Approved version line', () => {
  it('names the date and the approver, and the list reads "Approved"', () => {
    const rubric = {
      shown: { version: 1, successStatement: '', competencies: [competency('Test automation design')] },
      history: [
        {
          version: 1,
          status: 'approved' as const,
          approved: { by: 'Head of Engineering', at: new Date('2026-12-08T09:00:00Z') },
          note: null,
          returnNote: null,
        },
      ],
      edit: null,
      review: null,
      approvable: null,
      approvedCompetencies: 1,
      guides: {},
    };
    show({ status: 'ready', rubric }, { editor: editor(), invitedOwner: 'Huda Client' });
    expect(screen.getByText('Version 1, approved 8 December 2026 by Head of Engineering')).toBeTruthy();
    expect(screen.getAllByText('What the job needs')).toHaveLength(1);
    expect(screen.getByText('Approved')).toBeTruthy();
    // Nothing is open, so an edit makes the next version; a pending owner reads as invited.
    expect(screen.getByText('Editing a weight creates version 2')).toBeTruthy();
    expect(screen.getByText('Editing a weight creates a new version that needs approval again.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Hiring owner: invited Huda Client, not yet accepted' })).toBeTruthy();
  });

  // Review of AIV-P1-508: the chip is the shown version's state, and an edit goes into the open draft.
  it('with version 2 approved and a version 3 draft, the list reads "Approved" and edits go into version 3', () => {
    const v2 = { version: 2, successStatement: '', competencies: [competency('Test automation design')] };
    const draft = {
      versionId: '0190d4a2-0000-7000-8000-000000000508',
      revision: 0,
      version: 3,
      changeNote: null,
      approvedVersion: 2,
      successStatement: '',
      competencies: v2.competencies,
    };
    show(
      {
        status: 'ready',
        rubric: {
          shown: v2,
          history: [line(3, 'draft'), line(2, 'approved')],
          edit: null,
          review: null,
          approvable: draft,
          approvedCompetencies: 1,
          guides: {},
        },
      },
      { editor: editor() },
    );
    expect(screen.getByText('Approved')).toBeTruthy();
    expect(screen.queryByText('Draft, needs approval')).toBeNull();
    expect(screen.getByText('Edits go into version 3, not yet approved')).toBeTruthy();
    // AIV-P1-781 (F76): one statement about versions while one is open.
    expect(screen.queryByText(/creates (a new )?version/)).toBeNull();
  });

  it('keeps the version line on screen while editing', () => {
    const rubric = {
      shown: { version: 2, successStatement: '', competencies: [competency('API design')] },
      history: [],
      edit: null,
      review: null,
      approvable: null,
      approvedCompetencies: 1,
      guides: {},
    };
    show({ status: 'ready', rubric }, { editor: editor({ editing: true, competencies: rubric.shown.competencies }) });
    expect(screen.getByText('Editing a weight creates version 3')).toBeTruthy();
  });
});

// AIV-P1-190 and AIV-P1-557: a competency's level guide: the five levels by word, indicators as guidance, code anchors.
describe('The level guide on a rubric competency', () => {
  const rubric = {
    shown: {
      version: 2,
      successStatement: '',
      competencies: [competency('Test automation design'), competency('Stakeholder communication')],
    },
    history: [],
    edit: null,
    review: null,
    approvable: null,
    approvedCompetencies: 2,
    guides: {
      2: {
        'Test automation design': {
          levels: {
            1: 'Runs a suite',
            2: 'Writes a test alone',
            3: 'Owns a suite',
            4: 'Leads the suite design',
            5: 'Sets the standard',
          },
          indicators: ['Tests run in CI'],
          negativeIndicators: ['Fixed sleeps in every test'],
          anchors: {
            1: ['Tests only check that a page loads or a call returns', 'fixed sleeps instead of waits on a condition'],
            3: ['Assertions on behaviour'],
            5: ['Edge and failure cases covered'],
          },
        },
        'Stakeholder communication': {
          levels: { 1: 'Joins a meeting', 3: 'Runs a review', 5: 'Sets the plan' },
          indicators: [],
          negativeIndicators: [],
          anchors: null,
        },
      },
    },
  };

  it('opens closed, names all five levels by word, shows indicators as guidance and the anchors line by line', async () => {
    show({ status: 'ready', rubric });
    const [toggle] = screen.getAllByText('Level guide');
    const details = toggle?.closest('details');
    expect(details?.open).toBe(false);
    await userEvent.click(toggle as HTMLElement);
    expect(details?.open).toBe(true);
    for (const [word, text] of [
      ['Foundation (1 of 5)', 'Runs a suite'],
      ['Developing (2 of 5)', 'Writes a test alone'],
      ['Proficient (3 of 5)', 'Owns a suite'],
      ['Advanced (4 of 5)', 'Leads the suite design'],
      ['Expert (5 of 5)', 'Sets the standard'],
    ] as const)
      expect(details?.textContent).toContain(`${word}${text}`);
    expect(details?.textContent).toContain('Tests run in CI');
    expect(details?.textContent).toContain('Fixed sleeps in every test');
    expect(details?.textContent).toContain('Guidance for reviewers. It never changes a score.');
    expect(details?.textContent).toContain(
      'Foundation (1 of 5) Tests only check that a page loads or a call returns; fixed sleeps instead of waits on a condition.',
    );
  });

  it('a competency with no code anchors says so, and a version before level 2 and 4 leaves those rows out', async () => {
    show({ status: 'ready', rubric });
    const details = screen.getAllByText('Level guide')[1]?.closest('details');
    await userEvent.click(details?.querySelector('summary') as HTMLElement);
    expect(details?.textContent).toContain('No code anchors yet');
    expect(details?.textContent).not.toContain('Developing (2 of 5)');
    expect(details?.textContent).toContain('Proficient (3 of 5)Runs a review');
  });
});

describe('Scenario: Weights must total 100', () => {
  it('says the total is wrong and disables "Save" and the send', () => {
    show(
      {
        status: 'ready',
        rubric: {
          shown: null,
          history: [],
          edit: {
            base: { versionId: '0190d4a2-0000-7000-8000-000000000509', revision: 0 },
            successStatement: '',
            competencies: [],
          },
          review: null,
          approvable: null,
          approvedCompetencies: 0,
          guides: {},
        },
      },
      { editor: editor({ editing: true, total: 95, canSave: false, onSend: vi.fn() }) },
    );
    expect(screen.getByText('Weights total 95%. They must total 100%.')).toBeTruthy();
    for (const name of ['Save', 'Send changes for approval'])
      expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
    // The page's bottom bar holds Cancel, Save and the send (AIV-P1-761); "Add competency" stays with the table.
    const bar = document.querySelector('[data-page-bar]') as HTMLElement;
    expect(
      within(bar)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Cancel', 'Save', 'Send changes for approval']);
    expect(bar.contains(screen.getByRole('button', { name: 'Add competency' }))).toBe(false);
  });
});
