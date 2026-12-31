// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RubricView } from '@/features/rubric/domain/rubric.ts';
import { RubricEditable } from './RubricEditable.tsx';

// AIV-P1-508: the page head's Approve and the assistant strip, as RubricEditable composes them. Synthetic ids only.
let ask: ((question: string) => void) | null = null;
vi.mock('@/features/assistant', () => ({ useAskAssistant: () => ask }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), unstable_rethrow: vi.fn() }));
vi.mock('@/features/rubric/services/saveRubricDraft.ts', () => ({ saveRubricDraft: vi.fn() }));
vi.mock('@/features/rubric/services/decideRubric.ts', () => ({ decideRubric: vi.fn() }));
vi.mock('@/features/rubric/services/sendRubricForApproval.ts', () => ({ sendRubricForApproval: vi.fn() }));

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const competencies = [
  {
    name: 'API design',
    evidenceExpected: 'A public API',
    weightPercent: 100,
    levelNeeded: 3,
    type: 'mandatory' as const,
    origin: 'from_description' as const,
  },
];
const draft = {
  versionId: '0190d4a2-0000-7000-8000-000000000508',
  revision: 0,
  version: 1,
  changeNote: null,
  approvedVersion: null,
  successStatement: '',
  competencies,
};
const rubric: RubricView = {
  shown: { version: 1, successStatement: '', competencies },
  history: [{ version: 1, status: 'draft', approved: null, note: null, returnNote: null }],
  edit: { base: { versionId: draft.versionId, revision: 0 }, successStatement: '', competencies },
  review: null,
  approvable: draft,
  approvedCompetencies: 0,
  guides: {},
};

const show = (more: Partial<Parameters<typeof RubricEditable>[0]> = {}) =>
  render(
    <IntlProvider {...intl}>
      <RubricEditable
        jobId="0190d4a2-0000-7000-8000-000000000001"
        jobTitle="Platform Engineer"
        rubric={rubric}
        hiringOwner={null}
        invitedOwner={null}
        canEdit
        approver="recruiter"
        link={null}
        outbound={false}
        saved={false}
        flagged={[]}
        listing={null}
        forClient={false}
        {...more}
      />
    </IntlProvider>,
  );

describe('The head Approve and the assistant strip', () => {
  it('both show to a recruiter who may ask, and step aside while editing', async () => {
    ask = vi.fn();
    show();
    expect(screen.getByRole('button', { name: 'Approve scoring guide' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Which competency carries the most weight?' }));
    expect(ask).toHaveBeenCalledWith('Which competency carries the most weight?');
    await userEvent.click(screen.getByRole('button', { name: 'Edit scoring guide' }));
    expect(screen.queryByRole('button', { name: 'Approve scoring guide' })).toBeNull();
    expect(screen.queryByText('Ask Credalent, or let your agent do it')).toBeNull();
  });

  it('draws no strip where the member may not ask', () => {
    ask = null;
    show();
    expect(screen.queryByText('Ask Credalent, or let your agent do it')).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve scoring guide' })).toBeTruthy();
  });
});

// AIV-P1-773 (S5 of the review): the lines the page found reach the approval preview through this component.
// SAFETY: mutation check: `flagged` not passed on to RubricDecisionActions -> this test failed.
describe('Scenario: The recruiter is told the text will be public, and decides', () => {
  it('"Approve scoring guide" opens a preview that quotes the flagged line', async () => {
    ask = null;
    show({ flagged: [{ line: 'Women only.', asks: ['gender'] }] });
    await userEvent.click(screen.getByRole('button', { name: 'Approve scoring guide' }));
    const card = screen.getByRole('dialog', { name: 'Preview: approve scoring guide version 1' });
    expect(card.textContent).toContain('“Women only.” asks for a gender.');
    expect(screen.getByRole('button', { name: 'Confirm approval' })).toBeTruthy();
  });
});

describe('With outbound email off (AIV-P1-165)', () => {
  const owner = { hiringOwner: 'Huda Al Mansoori' };

  it('offers no send for approval, reading or editing; with email on it does', async () => {
    ask = null;
    show({ ...owner, outbound: true });
    expect(screen.getByRole('button', { name: 'Send to the hiring owner' })).toBeTruthy();
    cleanup();
    show(owner);
    expect(screen.queryByRole('button', { name: 'Send to the hiring owner' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Edit scoring guide' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send changes for approval' })).toBeNull();
  });
});

// AIV-P1-775 (F11). SAFETY: mutation check: the approved check removed -> this test failed
describe('Scenario: The banner follows the guide', () => {
  const banner = /marked as a draft/;
  it('shows after the save while version 1 is a draft, and goes once it is approved', () => {
    ask = null;
    show({ saved: true });
    expect(screen.getByText(banner)).toBeTruthy();
    cleanup();
    show({
      saved: true,
      rubric: {
        ...rubric,
        history: [{ version: 1, status: 'approved', approved: null, note: null, returnNote: null }],
      },
    });
    expect(screen.queryByText(banner)).toBeNull();
  });
});
