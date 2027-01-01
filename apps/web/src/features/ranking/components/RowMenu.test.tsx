// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RereadView } from '@/features/evidence-profile/domain/reread.ts';
import type { CandidateRow } from '../domain/ranking.ts';
import { RowMenu } from './RowMenu.tsx';

// AIV-P1-703: "Re-read CV and links" opens a preview. Synthetic cast only.
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const target = { candidateId: 'p1', jobId: 'j1' };
const reread = { target, running: false, askedAt: '2026-12-01T09:00:00.000Z', links: null };
const row = { id: 'a1', personId: 'p1', name: 'Fatima Al Hammadi', reread } as unknown as CandidateRow;

describe('RowMenu: Re-read CV and links (AIV-P1-703)', () => {
  // The preview, Confirm and the outcome: ProfileReread.test.tsx in the candidate profile's route.
  it('Scenario: the menu opens the preview for that candidate and job, and asks for nothing', async () => {
    const view: RereadView = {
      pending: false,
      planFor: () => undefined,
      outcomeFor: () => 2,
      onOpen: vi.fn(),
      onClose: vi.fn(),
      onConfirm: vi.fn(async () => undefined),
    };
    render(
      <IntlProvider {...intl}>
        <RowMenu row={row} jobId="j1" rereadView={view} />
      </IntlProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /more actions for fatima/i }));
    await user.click(await screen.findByRole('menuitem', { name: /re-read fatima al hammadi/i }));
    expect(view.onOpen).toHaveBeenCalledExactlyOnceWith(target);
    expect(view.onConfirm).not.toHaveBeenCalled();
    expect(screen.getByText('CV read again. 2 links queued.')).toBeTruthy();
  });

  // SAFETY: mutation check: the item ignored reread.running -> this test failed (opened the preview)
  it('Scenario: a CV being read cannot be asked for again', async () => {
    const view: RereadView = {
      pending: false,
      planFor: () => undefined,
      outcomeFor: () => null,
      onOpen: vi.fn(),
      onClose: vi.fn(),
      onConfirm: vi.fn(async () => undefined),
    };
    render(
      <IntlProvider {...intl}>
        <RowMenu row={{ ...row, reread: { ...reread, running: true } }} jobId="j1" rereadView={view} />
      </IntlProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /more actions for fatima/i }));
    const item = await screen.findByRole('menuitem', { name: /re-read fatima al hammadi/i });
    await user.click(item);
    expect(view.onOpen).not.toHaveBeenCalled();
  });
});

// AIV-P1-799 (R34). mutation check: left `plan` out of the step's action -> this test failed (a link, nothing planned)
describe('RowMenu: the next round', () => {
  it('"Schedule Round 2" plans the round the person was advanced to', async () => {
    const onPlan = vi.fn();
    const interview = { id: 'i-1', round: 1, roundName: null, status: 'completed', scheduledAt: null, today: false };
    const advanced = { ...row, reread: undefined, stage: 'round2_shortlist', interview } as unknown as CandidateRow;
    render(
      <IntlProvider {...intl}>
        <RowMenu row={advanced} jobId="j1" planNext={{ pending: false, outcome: null, interviewId: null, onPlan }} />
      </IntlProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /more actions for fatima/i }));
    await user.click(await screen.findByRole('menuitem', { name: /^Schedule Round 2/ }));
    expect(onPlan).toHaveBeenCalledExactlyOnceWith('i-1');
  });
});
