// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { reasonReady, shortId, type StatusChangeView, type WorkspaceRow } from '../domain/workspaces.ts';
import { StatusChange } from './StatusChange.tsx';
import { WorkspaceDetail } from './WorkspaceDetail.tsx';

// AIV-P2-037: the status change card and the operator actions history. Synthetic names (personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const PREVIEW_BODY =
  'Members cannot sign in. Published jobs come off the candidate site. Candidates who applied are told the job is paused. Nothing is deleted. Nothing changes until you confirm.';

function Card({
  onConfirm,
  change = 'suspend',
  done = null,
  asks = false,
  waiting = false,
}: {
  waiting?: boolean;
  asks?: boolean;
  onConfirm: () => Promise<void>;
  change?: StatusChangeView['change'];
  done?: StatusChangeView['done'];
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <IntlProvider {...intl}>
      <StatusChange
        waiting={waiting}
        name="Gulf Talent Partners"
        asks={asks}
        change={change}
        open={open}
        onOpenChange={setOpen}
        reason={reason}
        onReasonChange={setReason}
        needsReason={change !== 'approve'}
        canConfirm={change === 'approve' || reasonReady(reason)}
        onConfirm={onConfirm}
        done={done}
      />
    </IntlProvider>
  );
}

describe('Scenario: Suspending needs a reason and a confirmation', () => {
  it('shows the preview, and Suspend stays disabled until the reason has at least 10 characters', async () => {
    const onConfirm = vi.fn(async () => {});
    render(<Card onConfirm={onConfirm} />);
    await userEvent.click(screen.getByRole('button', { name: 'Suspend workspace Gulf Talent Partners' }));
    const dialog = screen.getByRole('dialog', { name: 'Suspend Gulf Talent Partners?' });
    expect(dialog.textContent).toContain(PREVIEW_BODY);
    const confirm = within(dialog).getByRole('button', { name: 'Suspend' }) as HTMLButtonElement;
    const reason = within(dialog).getByRole('textbox', { name: 'Reason (required, shown to the workspace’s members)' });
    await userEvent.type(reason, '  123456789 ');
    expect(confirm.disabled).toBe(true);
    await userEvent.type(reason, '0');
    expect(confirm.disabled).toBe(false);
    await userEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('Reactivate uses the same card with its own words', async () => {
    render(<Card onConfirm={async () => {}} change="reactivate" />);
    await userEvent.click(screen.getByRole('button', { name: 'Reactivate Gulf Talent Partners' }));
    expect(screen.getByRole('dialog', { name: 'Reactivate Gulf Talent Partners?' })).toBeTruthy();
  });
});

describe('Scenario: Ask, then agree (the person who asked)', () => {
  it('for a role that may not suspend alone the button reads "Ask a second person to agree", not "Confirm"', async () => {
    const onConfirm = vi.fn(async () => {});
    render(<Card onConfirm={onConfirm} asks />);
    await userEvent.click(screen.getByRole('button', { name: 'Suspend workspace Gulf Talent Partners' }));
    const dialog = screen.getByRole('dialog', { name: 'Suspend Gulf Talent Partners?' });
    expect(within(dialog).queryByRole('button', { name: 'Confirm' })).toBeNull();
    await userEvent.type(within(dialog).getByRole('textbox', { name: /^Reason/ }), 'Pilot ended on 30 Nov 2026');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ask a second person to agree' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('Pia sees "Waiting for a second person", not "Workspace suspended." (AIV-P2-200)', () => {
    render(<Card onConfirm={async () => {}} done="waiting" />);
    expect(screen.getByRole('status').textContent).toBe(
      'Waiting for a second person. Nothing changes until another owner or admin agrees.',
    );
  });
});

describe('Scenario: A change that already waits is not offered again (AIV-P2-237)', () => {
  it('says it waits, with no button to ask with', () => {
    render(<Card onConfirm={async () => {}} waiting />);
    // A link, so the page header, which hides actions with no control, still shows it.
    const link = screen.getByRole('link', { name: 'Suspend workspace: waiting for a second person' });
    expect(link.getAttribute('href')).toBe('/ops');
    expect(document.activeElement).not.toBe(link);
  });

  it('takes the focus when it replaces the button just confirmed', () => {
    render(<Card onConfirm={async () => {}} waiting done="waiting" />);
    expect(document.activeElement).toBe(screen.getByRole('link'));
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Scenario: The reason field is a shared Field', () => {
  it('describes the reason by its hint', async () => {
    render(<Card onConfirm={async () => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'Suspend workspace Gulf Talent Partners' }));
    const reason = screen.getByRole('textbox', { name: /reason/i });
    const hintId = reason.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(hintId)?.textContent).toMatch(/10 characters/);
  });
});

describe('Scenario: Trigger names start with the visible text (WCAG 2.5.3)', () => {
  it.each(['suspend', 'reactivate', 'approve', 'reject'] as const)(
    '%s keeps its visible word at the start of its name',
    (change) => {
      render(<Card onConfirm={async () => {}} change={change} />);
      const button = screen.getAllByRole('button')[0] as HTMLElement;
      const name = button.getAttribute('aria-label') ?? '';
      // An icon-only trigger shows its word as a tooltip, so its name carries the word too.
      expect(
        name.startsWith(
          { suspend: 'Suspend', reactivate: 'Reactivate', approve: 'Approve', reject: 'Do not approve' }[change],
        ),
      ).toBe(true);
      if (button.textContent) expect(name.startsWith(button.textContent)).toBe(true);
    },
  );
});

describe('Scenario: A suspension is applied and audited', () => {
  const workspace: WorkspaceRow = {
    id: '0190d4a2-0000-7000-8000-0000000000b2',
    name: 'Gulf Talent Partners',
    type: 'agency',
    createdAt: new Date('2026-11-18T23:30:00Z'),
    synthetic: true,
    status: 'suspended',
    activeMembers: 4,
    trialEndsOn: null,
    trialExtendedDays: 0,
    trialEnded: false,
    jobs: 2,
    ai: null,
  };

  it('shows status "Suspended" with its icon and word, and the action with its time and reason', () => {
    render(
      <IntlProvider {...intl}>
        <WorkspaceDetail
          workspace={workspace}
          history={[
            {
              action: 'workspace.suspended',
              occurredAt: new Date('2026-11-19T05:30:00Z'),
              reason: 'Pilot ended on 30 November 2026',
            },
          ]}
        />
      </IntlProvider>,
    );
    // AIV-P1-765: the Workspaces list's short id, as text on the page.
    const id = screen.getAllByRole('term').find((t) => t.textContent === 'ID')?.nextElementSibling;
    expect(id?.textContent).toBe(shortId(workspace.id));
    const status = screen.getAllByRole('term').find((t) => t.textContent === 'Status')?.nextElementSibling;
    expect(status?.textContent).toBe('Suspended');
    expect(status?.querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('listitem').textContent).toBe(
      'Suspended on 19 November 2026 at 09:30 (Gulf time): Pilot ended on 30 November 2026',
    );
  });
});
