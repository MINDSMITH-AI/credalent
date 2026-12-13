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
vi.mock('@/features/rubric/services/publishListing.ts', () => ({ publishListing: vi.fn() }));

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
  codeAnchors: {},
};

const show = () =>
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
        publication={{
          published: false,
          approved: false,
          slug: null,
          descriptor: null,
          competencies: 0,
          applicationsOpenOn: '',
          applicationsCloseOn: '',
          applications: null,
        }}
      />
    </IntlProvider>,
  );

describe('The head Approve and the assistant strip', () => {
  it('both show to a recruiter who may ask, and step aside while editing', async () => {
    ask = vi.fn();
    show();
    expect(screen.getByRole('button', { name: 'Approve scoring guide' })).toBeTruthy();
    await userEvent.click(
      screen.getByRole('button', { name: 'Compare with our last scoring guide for a similar job' }),
    );
    expect(ask).toHaveBeenCalledWith('Compare with our last scoring guide for a similar job');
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
