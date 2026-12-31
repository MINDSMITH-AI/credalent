// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ReviewView, RubricDecisionView } from '../domain/rubric.ts';
import { RubricDecision, RubricDecisionActions } from './RubricDecision.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const review: ReviewView = {
  versionId: 'v2',
  revision: 1,
  version: 2,
  changeNote: 'Product judgement raised from 10% to 15%.',
  approvedVersion: 1,
  successStatement: '',
  competencies: [
    {
      name: 'LLM systems in production',
      evidenceExpected: 'A shipped assistant',
      weightPercent: 100,
      levelNeeded: 4,
      type: 'mandatory',
      origin: 'from_description',
    },
  ],
};
const decision = (more: Partial<RubricDecisionView> = {}): RubricDecisionView => ({
  returning: false,
  note: '',
  pending: false,
  status: 'idle',
  decided: null,
  approving: false,
  onApprovingChange: vi.fn(),
  reason: '',
  onReason: vi.fn(),
  keepOff: false,
  onKeepOff: vi.fn(),
  onApprove: vi.fn(async () => {}),
  onStartReturn: vi.fn(),
  onCancelReturn: vi.fn(),
  onNote: vi.fn(),
  onReturn: vi.fn(),
  onSend: vi.fn(),
  ...more,
});
type Shown = Parameters<typeof RubricDecision>[0] &
  Pick<Parameters<typeof RubricDecisionActions>[0], 'flagged' | 'canSend' | 'listing' | 'canKeepOff' | 'forClient'>;
// The panel and its head buttons, as RubricEditable places them (AIV-P1-508).
const show = (more: Partial<Shown> = {}) => {
  const props: Shown = {
    review,
    decision: decision(),
    outdatedLink: false,
    canReturn: true,
    canSend: false,
    withOwner: false,
    flagged: [],
    listing: null,
    canKeepOff: true,
    forClient: false,
    ...more,
  };
  return render(
    <IntlProvider {...intl}>
      <RubricDecisionActions {...props} />
      <RubricDecision {...props} />
    </IntlProvider>,
  );
};

describe('Scenario: Approve (AIV-P1-014)', () => {
  // SAFETY: mutation check: called decision.onApprove when the preview opens -> this test failed (approved on open)
  it('shows what changed and "Approve scoring guide", which only opens the preview', async () => {
    const d = decision();
    show({ decision: d });
    expect(screen.getByText('What changed since version 1')).toBeTruthy();
    expect(screen.getByText('Product judgement raised from 10% to 15%.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Approve scoring guide' }));
    expect(d.onApprovingChange).toHaveBeenCalledWith(true);
    expect(d.onApprove).not.toHaveBeenCalled();
  });

  // AIV-P1-165 "Approving is confirmed and audited": the shared preview-confirm card.
  it('the preview shows the version, its competencies and a reason field; Confirm waits for the reason', async () => {
    const d = decision({ approving: true });
    show({ decision: d });
    const card = screen.getByRole('dialog', { name: 'Preview: approve scoring guide version 2' });
    expect(card.textContent).toContain('LLM systems in production');
    expect(card.textContent).toContain('100% · Advanced (4 of 5) · Mandatory');
    expect(screen.getByRole('button', { name: 'Confirm approval' }).hasAttribute('disabled')).toBe(true);
    await userEvent.type(screen.getByRole('textbox', { name: 'Reason, recorded in the audit log' }), 'M');
    expect(d.onReason).toHaveBeenCalledWith('M');
    expect(d.onApprove).not.toHaveBeenCalled();
  });

  // AIV-P1-773 Scenario: The recruiter is told the text will be public, and decides.
  it('quotes each flagged description line in the preview, and still lets her confirm', async () => {
    const d = decision({ approving: true, reason: 'Matches the job description' });
    show({
      decision: d,
      flagged: [
        {
          line: 'Male candidates only, aged 25 to 35, single, Arab nationals preferred.',
          asks: ['gender', 'age', 'marital', 'nationality'],
        },
        { line: 'Attach a recent photo.', asks: ['photo'] },
      ],
    });
    const card = screen.getByRole('dialog', { name: 'Preview: approve scoring guide version 2' });
    expect(card.textContent).toContain(
      'Candidates who can see this job read these lines as written. They ask for something other than the work. Consider removing them.',
    );
    expect(
      within(card)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(
      expect.arrayContaining([
        '“Male candidates only, aged 25 to 35, single, Arab nationals preferred.” asks for a gender, an age, a marital status, and a nationality.',
        '“Attach a recent photo.” asks for a photo.',
      ]),
    );
    expect((await axe.run(card)).violations).toEqual([]);
    // A warning only: nothing is blocked, the person decides.
    await userEvent.click(screen.getByRole('button', { name: 'Confirm approval' }));
    expect(d.onApprove).toHaveBeenCalledOnce();
  });

  it('with no flagged line the preview says nothing about the description', () => {
    show({ decision: decision({ approving: true }) });
    expect(screen.queryByText(/reads? th(is|ese) lines? as written/)).toBeNull();
  });

  it('only Confirm approves; Cancel closes the preview and approves nothing', async () => {
    const d = decision({ approving: true, reason: 'Matches the job description' });
    show({ decision: d });
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(d.onApprovingChange).toHaveBeenCalledWith(false);
    expect(d.onApprove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm approval' }));
    expect(d.onApprove).toHaveBeenCalledOnce();
  });

  // AIV-P1-781 Scenario: Approval says the job goes public (F77).
  it('says the job goes on the public Jobs page at once, and offers to keep it off', async () => {
    const d = decision({ approving: true, reason: 'Ready' });
    show({ decision: d, listing: { place: 'goesPublic', from: null } });
    const card = screen.getByRole('dialog', { name: 'Preview: approve scoring guide version 2' });
    expect(card.textContent).toContain('The job also appears on the public Jobs page at once.');
    await userEvent.click(within(card).getByRole('checkbox', { name: 'Keep this job off the Jobs page' }));
    expect(d.onKeepOff).toHaveBeenCalledWith(true);
    expect(d.onApprove).not.toHaveBeenCalled();
    expect((await axe.run(card)).violations).toEqual([]);
    cleanup();
    show({ decision: decision({ approving: true, keepOff: true }), listing: { place: 'goesPublic', from: null } });
    expect(screen.queryByText(/appears on the public Jobs page/)).toBeNull();
  });

  it('names the day the job appears from when its applications open later, not "at once"', () => {
    show({ decision: decision({ approving: true }), listing: { place: 'goesPublic', from: '2027-01-10' } });
    const card = screen.getByRole('dialog', { name: 'Preview: approve scoring guide version 2' });
    expect(card.textContent).toContain(
      'The job appears on the public Jobs page from 10 January 2027, when its applications open.',
    );
    expect(card.textContent).not.toContain('at once');
    expect(card.textContent).toContain('Anyone with the link can apply once applications open on 10 January 2027.');
    expect(card.textContent).not.toContain('can still apply');
    expect(within(card).getByRole('checkbox', { name: 'Keep this job off the Jobs page' })).toBeTruthy();
  });

  it('tells a hiring owner, who may not hide a job, without the choice; and says nothing when it is not listed', () => {
    show({ decision: decision({ approving: true }), listing: { place: 'goesPublic', from: null }, canKeepOff: false });
    expect(screen.getByText(/appears on the public Jobs page at once/)).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
    cleanup();
    show({ decision: decision({ approving: true }) });
    expect(screen.queryByText(/public Jobs page/)).toBeNull();
  });

  // F79: what candidates will read is on the card before Confirm.
  it('shows each competency’s evidence and says candidates read it', () => {
    show({ decision: decision({ approving: true }) });
    const card = screen.getByRole('dialog', { name: 'Preview: approve scoring guide version 2' });
    expect(card.textContent).toContain('read each competency with its evidence, as written here.');
    expect(card.textContent).toContain('A shipped assistant');
    cleanup();
    show({ decision: decision({ approving: true }), forClient: true });
    const client = screen.getByRole('dialog', { name: 'Preview: approve scoring guide version 2' });
    expect(client.textContent).toContain(
      'This is a client’s job, so candidates read a general sentence under each competency, not the evidence written in this guide.',
    );
    expect(client.textContent).not.toContain('as written here');
    expect(client.textContent).not.toContain('A shipped assistant');
  });

  // AIV-P1-165 "No empty success box".
  it('before any decision the status region is empty and draws no box', () => {
    show();
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    expect(status.className).toBe('sr-only');
  });

  it('after approving, says assessment has started', () => {
    show({ review: null, decision: decision({ status: 'approved', decided: { version: 2, inForce: true } }) });
    expect(screen.getByRole('status').textContent).toBe(
      'Version 2 is approved. Assessment can now start for this job.',
    );
  });
});

describe('Scenario: Return with a note', () => {
  it('"Return version 2" stays disabled until a note is written', () => {
    show({ decision: decision({ returning: true, note: ' ' }) });
    expect(screen.getByRole('button', { name: 'Return version 2' }).hasAttribute('disabled')).toBe(true);
    cleanup();
    const d = decision({ returning: true, note: 'Arabic NLP should be desirable' });
    show({ decision: d });
    expect(screen.getByRole('textbox', { name: 'Note for the recruiter' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Return version 2' }).hasAttribute('disabled')).toBe(false);
    // One primary per view: the head's Approve steps aside while the note is written.
    expect(screen.queryByRole('button', { name: 'Approve scoring guide' })).toBeNull();
  });
});

describe('Scenario: Approving an outdated version is refused', () => {
  it('an outdated link says "A newer version is waiting for you" above the newer copy\'s changes', () => {
    show({ outdatedLink: true });
    expect(screen.getByText('A newer version is waiting for you')).toBeTruthy();
  });

  it('a decision on a copy that changed meanwhile is refused with a reload message', () => {
    show({ decision: decision({ status: 'stale' }) });
    expect(screen.getByRole('alert').textContent).toContain(
      'This version changed since you opened it. Reload to see the latest.',
    );
  });

  it.each([
    ['saveFailed', 'We could not save your changes. Try again.'],
    ['saveForbidden', 'You do not have access to do this.'],
  ] as const)('a decision that threw (%s) says "%s" and keeps the panel', (status, text) => {
    show({ decision: decision({ status }) });
    expect(screen.getByRole('alert').textContent).toContain(text);
    expect(screen.getByRole('button', { name: 'Approve scoring guide' })).toBeTruthy();
  });
});

describe('Scenario: A recruiter approves their own draft (ADR-014)', () => {
  it('offers "Approve scoring guide" and no "Return with a note", with no on-behalf note', async () => {
    const d = decision();
    show({ decision: d, canReturn: false });
    expect(screen.getByText('Version 2 is ready for you to approve')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Return with a note' })).toBeNull();
    expect(screen.queryByText(/on their behalf/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve scoring guide' })).toBeTruthy();
  });

  it('a version sent to the hiring owner can be returned by them', () => {
    show();
    expect(screen.getByRole('button', { name: 'Return with a note' })).toBeTruthy();
  });

  it('a draft of a job with a hiring owner offers "Send to the hiring owner", which only the recruiter triggers', async () => {
    const d = decision();
    show({ decision: d, canReturn: false, canSend: true });
    await userEvent.click(screen.getByRole('button', { name: 'Send to the hiring owner' }));
    expect(d.onSend).toHaveBeenCalledOnce();
    expect(d.onApprove).not.toHaveBeenCalled();
  });

  it('a version the recruiter sent is "with the hiring owner", still approvable by them, not returnable', () => {
    show({ canReturn: false, withOwner: true });
    expect(screen.getByText('Version 2 is with the hiring owner')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Approve scoring guide' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Return with a note' })).toBeNull();
  });

  it('after sending, says the hiring owner has it', () => {
    show({ decision: decision({ status: 'sent' }), canReturn: false });
    expect(screen.getByRole('status').textContent).toBe(
      'Sent to the hiring owner. They can approve it or return it with a note. You can still approve it yourself.',
    );
  });
});
