// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useCancelEndController,
  useDeletePlanController,
  useDeleteSubscriptionController,
} from '@/features/ops/hooks/useRemovalControllers.ts';
import { CancelEnd } from '@/features/ops/components/CancelEnd.tsx';
import { DeletedList } from '@/features/ops/components/DeletedList.tsx';
import { DeletePlan } from '@/features/ops/components/DeletePlan.tsx';
import { DeleteSubscription } from '@/features/ops/components/DeleteSubscription.tsx';

// AIV-P2-240: the cards and the "Deleted" list, with their controllers. Synthetic data.
const server = vi.hoisted(() => ({
  previewPlanRemoval: vi.fn(),
  deletePlan: vi.fn(),
  previewSubscriptionRemoval: vi.fn(),
  deleteSubscription: vi.fn(),
  cancelSubscriptionEnd: vi.fn(),
}));
vi.mock('@/features/ops/services/plans.ts', () => server);
vi.mock('@/features/ops/services/account.ts', () => server);
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const REASON = 'Created by mistake';
const violations = async () => (await axe.run(document.body, { rules: { region: { enabled: false } } })).violations;

function Plan({ onDone }: { onDone: () => void }) {
  return <DeletePlan {...useDeletePlanController({ planId: 'p1', name: 'Team', onDone })} />;
}
function Subscription() {
  return <DeleteSubscription {...useDeleteSubscriptionController({ workspaceId: 'w1', offered: true })} />;
}
function Ending() {
  const ending = { planName: 'Team', endsOn: '2027-01-01', renewsOn: '2027-01-01' };
  return <CancelEnd {...useCancelEndController({ workspaceId: 'w1', ending })} />;
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('Delete plan', () => {
  it('says how many workspaces keep it, and deletes only after a reason and Confirm', async () => {
    server.previewPlanRemoval.mockResolvedValue({ ok: true, value: { name: 'Team', workspaces: 2, isDefault: false } });
    server.deletePlan.mockResolvedValue({ ok: true });
    const onDone = vi.fn();
    show(<Plan onDone={onDone} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete plan: Team' }));
    expect(await screen.findByText(/2 workspaces are on this plan and keep it/)).toBeTruthy();
    expect(await violations()).toEqual([]);
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    await userEvent.click(confirm);
    expect(server.deletePlan).not.toHaveBeenCalled();
    await userEvent.type(screen.getByRole('textbox'), REASON);
    await userEvent.click(confirm);
    expect(server.deletePlan).toHaveBeenCalledWith({ planId: 'p1', reason: REASON });
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('tells the operator to choose another default first, and cannot confirm', async () => {
    server.previewPlanRemoval.mockResolvedValue({ ok: true, value: { name: 'Team', workspaces: 0, isDefault: true } });
    show(<Plan onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete plan: Team' }));
    expect(await screen.findByText('This is the default plan. Choose another default plan first.')).toBeTruthy();
    await userEvent.type(screen.getByRole('textbox'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(server.deletePlan).not.toHaveBeenCalled();
  });
});

describe('Delete subscription', () => {
  it('says to end the subscription instead when an invoice was issued', async () => {
    server.previewSubscriptionRemoval.mockResolvedValue({ ok: false, error: 'invoiced' });
    show(<Subscription />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete subscription' }));
    expect(await screen.findByText(/End the subscription instead/)).toBeTruthy();
    await userEvent.type(screen.getByRole('textbox'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(server.deleteSubscription).not.toHaveBeenCalled();
  });

  it('shows what changes, and deletes the previewed subscription', async () => {
    server.previewSubscriptionRemoval.mockResolvedValue({
      ok: true,
      value: {
        subscriptionId: 's1',
        planName: 'Team',
        draftInvoices: 1,
        defaultPlanName: 'Starter',
        trialEndsOn: '2027-01-15',
        locks: [],
      },
    });
    server.deleteSubscription.mockResolvedValue({ ok: true });
    show(<Subscription />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete subscription' }));
    expect(await screen.findByText('The workspace leaves Team and reads Starter at once.')).toBeTruthy();
    expect(screen.getByText('1 draft invoice is hidden with it.')).toBeTruthy();
    expect(screen.getByText(/Its trial runs again until/)).toBeTruthy();
    await userEvent.type(screen.getByRole('textbox'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(server.deleteSubscription).toHaveBeenCalledWith({ workspaceId: 'w1', subscriptionId: 's1', reason: REASON });
  });
});

describe('Cancel the planned end', () => {
  it('confirms the day the card showed, and keeps a refusal on the card', async () => {
    server.cancelSubscriptionEnd.mockResolvedValue({ ok: false, error: 'end_arrived' });
    show(<Ending />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel the planned end' }));
    await userEvent.type(screen.getByRole('textbox'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(server.cancelSubscriptionEnd).toHaveBeenCalledWith({
      workspaceId: 'w1',
      endsOn: '2027-01-01',
      reason: REASON,
    });
    expect(await screen.findByText(/it can no longer be taken back/)).toBeTruthy();
  });
});

describe('the Deleted list', () => {
  it('shows who and when, and why behind the arrow', async () => {
    show(
      <DeletedList
        caption="Deleted plans"
        whatHeader="Plan for"
        rows={[
          { id: 'p1', name: 'Team', what: 'Workspace plans', at: '2026-12-30T08:00:00.000Z', by: null, reason: REASON },
        ]}
        renderRestore={() => <button type="button">Restore</button>}
      />,
    );
    expect(screen.getByRole('row', { name: /Team Workspace plans 30 December 2026 Unknown operator/ })).toBeTruthy();
    expect(screen.queryByText(`Reason: ${REASON}`)).toBeNull();
    const why = screen.getByRole('button', { name: 'Why it was deleted: Team' });
    await userEvent.click(why);
    expect(why.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(`Reason: ${REASON}`)).toBeTruthy();
    expect(await violations()).toEqual([]);
  });
});
