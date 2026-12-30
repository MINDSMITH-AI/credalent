// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RemovalTarget, RemoveFromJobView } from '../domain/removal.ts';
import { ProfileRemoval, RemoveFromJob } from './RemoveFromJob.tsx';

// AIV-P1-465: the lines the e2e seed does not reach: an open evidence request in the preview, and one person who moved
// between preview and confirm. Synthetic cast only (personas.md).
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (view: RemoveFromJobView) =>
  render(
    <IntlProvider {...intl}>
      <RemoveFromJob view={view} />
    </IntlProvider>,
  );
const target = (n: number, name: string): RemovalTarget => ({
  applicationId: `a${n}`,
  candidateId: `p${n}`,
  jobId: 'job',
  jobTitle: 'Senior AI Engineer',
  name,
});
const view = (overrides: Partial<RemoveFromJobView>): RemoveFromJobView => ({
  preview: null,
  opened: 1,
  onOpen: vi.fn(),
  reason: null,
  note: '',
  onReasonChange: vi.fn(),
  onNoteChange: vi.fn(),
  canConfirm: false,
  onConfirm: vi.fn(),
  onCancel: vi.fn(),
  done: null,
  onUndo: vi.fn(),
  onRestore: vi.fn(),
  restoreFailed: false,
  pending: false,
  ...overrides,
});

describe('RemoveFromJob', () => {
  it('Scenario: Refused once chosen for interview: the profile says where it ends and offers no removal', () => {
    render(
      <IntlProvider {...intl}>
        <ProfileRemoval
          row={{ stage: 'interview' }}
          name="Arjun Menon"
          view={view({})}
          onRemove={vi.fn()}
          onRestore={vi.fn()}
        />
      </IntlProvider>,
    );
    expect(screen.getByText('Chosen for interview: end this with a decision in the decision pack.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('Scenario: the preview says an open evidence request closes, and Confirm waits for a reason', () => {
    show(view({ preview: { targets: [target(1, 'Arjun Menon')], openRequests: 1 } }));
    expect(screen.getByRole('heading', { name: 'Remove 1 person from Senior AI Engineer?' })).toBeTruthy();
    expect(screen.getByText(/1 open evidence request is closed, so no more reminders go out\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove from job' }).hasAttribute('disabled')).toBe(true);
  });

  it('Scenario: one moved meanwhile: "1 of 2 done", why she stays, and Undo for the one removed', () => {
    show(
      view({
        done: {
          kind: 'removed',
          removed: [target(2, 'Rana Malik')],
          skipped: [{ name: 'Huda Al Mansoori', reason: 'chosen' }],
          total: 2,
        },
      }),
    );
    expect(
      screen.getByText(/1 of 2 done\. Huda Al Mansoori was chosen for interview meanwhile and stays on the job\./),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
  });

  // AIV-P1-784, F164.
  it('Scenario: moved on in another tab: nobody removed is said as that, not as a success, with no Undo', () => {
    show(
      view({
        done: { kind: 'removed', removed: [], skipped: [{ name: 'Huda Al Mansoori', reason: 'moved' }], total: 1 },
      }),
    );
    const said = screen.getByRole('alert').textContent;
    expect(said).toContain('Nobody was removed.');
    expect(said).toContain('Huda Al Mansoori had already moved on this job and stays as they are.');
    expect(screen.getByRole('status').textContent).toBe('');
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });
});
