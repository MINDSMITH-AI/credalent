// @vitest-environment jsdom
import type { MyApplication } from '@credalent/candidate-accounts';
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { doublePresses, tap } from '@credalent/ui/testing';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { WithdrawModel } from '../domain/withdraw.ts';
import { MyApplications } from './MyApplications.tsx';

afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const sae: MyApplication = {
  id: '0190d4a2-0000-7000-8000-00000000d001',
  title: 'Senior AI Engineer',
  descriptor: 'A BNPL fintech',
  location: 'DIFC, Dubai',
  slug: 'senior-ai-engineer-3f9a1c0b2d4e',
  stage: 'round_complete',
  round: 1,
  paused: false,
  request: {
    id: '0190d4a2-0000-7000-8000-00000000e001',
    state: 'waiting',
    count: 2,
    names: ['Arabic and bilingual NLP', 'Cost and reliability'],
  },
};
const bank: MyApplication = {
  ...sae,
  id: '0190d4a2-0000-7000-8000-00000000d002',
  title: 'Senior Software Engineer, Banking',
  descriptor: 'A retail bank',
  location: 'Dubai',
  slug: null,
  stage: 'evidence_reviewed',
  round: null,
  request: null,
};
const onConfirm = vi.fn();
/** The page as the controller drives it, with the dialog state held here and the action a spy. */
function Page({ applications, failed = false }: { applications: MyApplication[]; failed?: boolean }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const withdraw: WithdrawModel = {
    openId,
    pending: false,
    failed,
    onOpenChange: (id, open) => setOpenId(open ? id : null),
    onConfirm,
  };
  return <MyApplications firstName="Sara" applications={applications} withdraw={withdraw} />;
}
const show = (applications: MyApplication[], failed = false) =>
  render(
    <IntlProvider {...intl}>
      <Page applications={applications} failed={failed} />
    </IntlProvider>,
  );

describe('MyApplications (AIV-P3-012)', () => {
  it('Scenario: A Plus member cannot pay twice (AIV-P4-004): says they are already on Plus', () => {
    const withdraw: WithdrawModel = { openId: null, pending: false, failed: false, onOpenChange: vi.fn(), onConfirm };
    render(
      <IntlProvider {...intl}>
        <MyApplications firstName="Sara" applications={[]} withdraw={withdraw} alreadyPlus />
      </IntlProvider>,
    );
    expect(screen.getByRole('status').textContent).toBe('You are already on Plus');
  });

  it('Scenario: Published jobs come off the candidate site: her application reads "This job is paused" (AIV-P2-037)', () => {
    show([{ ...bank, paused: true }]);
    expect(screen.getByText('This job is paused')).toBeDefined();
    cleanup();
    show([bank]);
    expect(screen.queryByText('This job is paused')).toBeNull();
    // An application that has ended keeps its own outcome.
    for (const stage of ['not_taken_forward', 'withdrawn'] as const) {
      cleanup();
      show([{ ...bank, stage, paused: true }]);
      expect(screen.queryByText('This job is paused'), stage).toBeNull();
    }
  });

  it('Scenario: Sara sees her two applications', () => {
    show([sae, bank]);
    expect(screen.getByText('Sara, you have 2 applications in progress and 1 request waiting on you.')).toBeDefined();
    const [first, second] = screen.getAllByRole('listitem').map((row) => within(row));
    expect(first?.getByRole('heading', { name: 'Senior AI Engineer' })).toBeDefined();
    expect(first?.getByText('A BNPL fintech · DIFC, Dubai')).toBeDefined();
    expect(first?.getByText('Round 1 complete')).toBeDefined();
    expect(first?.getByText('The recruiter is deciding who goes to Round 2.')).toBeDefined();
    expect(first?.getByRole('link', { name: 'View job: Senior AI Engineer' }).getAttribute('href')).toBe(
      '/jobs/senior-ai-engineer-3f9a1c0b2d4e',
    );
    expect(second?.getByText('Evidence reviewed')).toBeDefined();
    expect(second?.getByText('No action needed from you yet.')).toBeDefined();
    // A job taken down has no page to open.
    expect(second?.queryByRole('link')).toBeNull();
  });

  it('Scenario: A waiting request is shown first', () => {
    show([bank, sae]);
    const card = within(screen.getByRole('region', { name: 'The recruiter asked for two pieces of evidence' }));
    expect(card.getByText('Senior AI Engineer. Arabic and bilingual NLP and Cost and reliability.')).toBeDefined();
    expect(card.getByRole('link', { name: 'Add evidence: Senior AI Engineer' }).getAttribute('href')).toBe(
      '/candidates/me/requests/0190d4a2-0000-7000-8000-00000000e001',
    );
  });

  // AIV-P2-229: a request of only questions or the "Practical facts" block names no competency and still counts.
  it.each([
    [1, 'The recruiter asked for one piece of evidence'],
    [3, 'The recruiter asked for three pieces of evidence'],
  ])('Scenario Outline: a request holding only questions or practical facts: %i reads "%s"', (count, heading) => {
    show([{ ...sae, request: { id: sae.id, state: 'waiting', count, names: [] } }]);
    const card = within(screen.getByRole('region', { name: heading }));
    expect(card.getByText('Senior AI Engineer.')).toBeDefined();
    expect(card.getByRole('link', { name: 'Add evidence: Senior AI Engineer' })).toBeDefined();
  });

  it('once sent, the card is gone and the application shows "Evidence sent" beside its stage', () => {
    show([{ ...sae, request: { id: sae.id, state: 'sent', count: 0, names: [] } }]);
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.getByText('Evidence sent')).toBeDefined();
    expect(screen.getByText('Round 1 complete')).toBeDefined();
  });

  it('an application not taken forward asks for nothing more', () => {
    show([{ ...sae, stage: 'not_taken_forward', round: null }]);
    expect(screen.queryByRole('link', { name: /Add evidence/ })).toBeNull();
    expect(screen.getByText('Sara, you have no applications in progress.')).toBeDefined();
  });

  it('a job that was never published shows its title alone', () => {
    show([{ ...bank, descriptor: null, location: null }]);
    expect(screen.getByRole('listitem').textContent).toBe(
      'Senior Software Engineer, BankingEvidence reviewedNo action needed from you yet.Withdraw application',
    );
    // Scenario: No requests.
    expect(screen.queryByRole('link', { name: /Add evidence/ })).toBeNull();
  });

  it('counts only applications in progress, and says nothing of requests when none waits', () => {
    show([
      { ...sae, request: null },
      { ...bank, stage: 'withdrawn' },
    ]);
    expect(screen.getByText('Sara, you have 1 application in progress.')).toBeDefined();
    expect(screen.getByText('Withdrawn')).toBeDefined();
  });

  it('Scenario: No applications yet', () => {
    show([]);
    // AIV-P1-377: the empty page says what it will show.
    expect(screen.getByText(/You will see each application here, with its status at every stage/)).toBeDefined();
    expect(screen.queryByText('You have not applied to any job yet.')).toBeNull();
    expect(screen.getByRole('link', { name: 'Browse jobs' }).getAttribute('href')).toBe('/jobs');
  });
});

describe('Withdraw an application (AIV-P3-014)', () => {
  it('Scenario: Withdrawing needs confirmation: the dialog says what happens, with "Withdraw" and "Cancel"', () => {
    show([sae, bank]);
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw application: Senior Software Engineer, Banking' }));
    const dialog = within(
      screen.getByRole('dialog', { name: 'Withdraw your application for Senior Software Engineer, Banking?' }),
    );
    expect(dialog.getByText('The hiring team will see that you withdrew. This cannot be undone.')).toBeDefined();
    fireEvent.click(dialog.getByRole('button', { name: 'Withdraw' }));
    expect(onConfirm).toHaveBeenCalledOnce();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('an application that ended, or was withdrawn, offers no withdrawal', () => {
    show([
      { ...sae, stage: 'withdrawn', round: null },
      { ...bank, stage: 'not_taken_forward' },
    ]);
    expect(screen.queryByRole('button', { name: /Withdraw application/ })).toBeNull();
  });

  it('a failed withdrawal says so in the dialog', () => {
    show([bank], true);
    fireEvent.click(screen.getByRole('button', { name: /^Withdraw application/ }));
    expect(screen.getByRole('alert').textContent).toBe('Your application could not be withdrawn. Try again.');
  });
});

// AIV-P1-768: at 390 px the confirm button can sit where the button that opened the dialog was.
const confirm = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Withdraw' });

// SAFETY: mutation check: `onePress` taken off "Withdraw" -> both cases failed
it.each(doublePresses)('a %s on "Withdraw application" opens the dialog and applies nothing', async (_, gesture) => {
  onConfirm.mockClear();
  show([bank]);
  await gesture(
    screen.getByRole('button', { name: 'Withdraw application: Senior Software Engineer, Banking' }),
    confirm,
  );
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(onConfirm).not.toHaveBeenCalled();
  // A later, separate press.
  await tap(confirm(), 'mouse');
  expect(onConfirm).toHaveBeenCalledOnce();
});

const cancel = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' });

// Withdraw's opener is wide enough to sit under "Cancel" too.
// SAFETY: mutation check: `onePress` taken off "Cancel" -> both cases failed
it.each(doublePresses)('a %s landing on "Cancel" leaves the dialog open', async (_, gesture) => {
  onConfirm.mockClear();
  show([bank]);
  await gesture(
    screen.getByRole('button', { name: 'Withdraw application: Senior Software Engineer, Banking' }),
    cancel,
  );
  expect(screen.getByRole('dialog')).toBeTruthy();
  // A later, separate press.
  await tap(cancel(), 'mouse');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onConfirm).not.toHaveBeenCalled();
});
