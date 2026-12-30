// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  decisionErrors,
  type AppealDecisionView,
  type AppealItem,
  type ListingDecisionView,
  type ModerationFilter,
  type QueueItem,
} from '../domain/moderation.ts';
import { AppealDecision } from './AppealDecision.tsx';
import { ListingDecision } from './ListingDecision.tsx';
import { ModerationQueue } from './ModerationQueue.tsx';

// AIV-P5-026 (#530): the moderation queue and one listing's decision card. Synthetic: Sample Logistics LLC.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const warehouse: QueueItem = {
  workspaceId: '0190d4a2-0000-7000-8000-0000000005a1',
  workspaceName: 'Sample Logistics LLC',
  jobId: '0190d4a2-0000-7000-8000-0000000005b1',
  title: 'Warehouse Supervisor',
  flags: [{ rule: 'photo' }, { rule: 'age', limit: 30 }],
};

/** The card with a real view model: errors appear only after Review, as the controller does. */
function Card({ item, onConfirm }: { item: QueueItem; onConfirm: () => Promise<void> }) {
  const [decision, setDecision] = useState<ListingDecisionView['decision']>(null);
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [open, setOpen] = useState(false);
  const errors = decisionErrors(decision, message, reason);
  return (
    <ListingDecision
      item={item}
      emailOn
      view={{
        decision,
        onDecisionChange: setDecision,
        message,
        onMessageChange: setMessage,
        reason,
        onReasonChange: setReason,
        errors: reviewed ? errors : { decision: false, message: false, reason: false },
        open,
        onOpenChange: (next) => {
          setReviewed(true);
          setOpen(next && !errors.decision && !errors.message && !errors.reason);
        },
        onConfirm,
      }}
    />
  );
}

const showCard = (item: QueueItem, onConfirm = vi.fn(async () => {})) =>
  render(
    <IntlProvider {...intl}>
      <Card item={item} onConfirm={onConfirm} />
    </IntlProvider>,
  );

describe('Scenario: A listing that asks for a photo and an age limit', () => {
  it('shows the finding and the suggestion, as the ticket words them', () => {
    showCard(warehouse);
    expect(screen.getByRole('heading', { name: 'Warehouse Supervisor · Sample Logistics LLC' })).toBeTruthy();
    expect(
      screen.getByText('Asks for a photo and states an age limit of 30. Neither is evidence of ability to do the job.'),
    ).toBeTruthy();
    expect(screen.getByText('Suggested:')).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Remove the photo request.',
      'Remove the age limit.',
    ]);
  });

  it('a listing that asks applicants to pay says so', () => {
    showCard({ ...warehouse, flags: [{ rule: 'pay' }] });
    expect(screen.getByText('Asks applicants to pay. A job must cost them nothing.')).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Remove the request to pay.']);
  });
});

describe('Scenario: Operator moderation covers the same kinds (AIV-P1-773)', () => {
  it('says each finding, and suggests every fix', () => {
    showCard({
      ...warehouse,
      flags: [{ rule: 'age', limit: 35 }, { rule: 'gender' }, { rule: 'marital' }, { rule: 'nationality' }],
    });
    expect(screen.getByText('States an age limit of 35. It is not evidence of ability to do the job.')).toBeTruthy();
    expect(screen.getByText('Asks for a gender. It is not evidence of ability to do the job.')).toBeTruthy();
    expect(screen.getByText('Asks about marital status. It is not evidence of ability to do the job.')).toBeTruthy();
    expect(screen.getByText('Asks for a nationality. It is not evidence of ability to do the job.')).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Remove the age limit.',
      'Remove the gender requirement.',
      'Remove the marital status requirement.',
      'Remove the nationality requirement.',
    ]);
  });
});

describe('Scenario: Trigger names start with the visible text (WCAG 2.5.3)', () => {
  it('"Review decision" is named "Review decision for <listing>"', () => {
    showCard(
      warehouse,
      vi.fn(async () => {}),
    );
    const button = screen.getByRole('button', { name: /^Review decision for / });
    expect(button.getAttribute('aria-label')?.startsWith(button.textContent ?? '')).toBe(true);
  });
});

describe('Scenario: Message required', () => {
  it('"Ask for a fix" with no message says what to write and moves focus to it', async () => {
    showCard(
      warehouse,
      vi.fn(async () => {}),
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Ask for a fix' }));
    await userEvent.click(screen.getByRole('button', { name: /^Review decision/ }));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Message to the owner (required)' }));
    expect(screen.getByText('Write what the owner should change in the listing.')).toBeTruthy();
  });
});

describe('Scenario: Reason required', () => {
  it('"Remove" with no reason says what to enter under the reason and opens no preview', async () => {
    const onConfirm = vi.fn(async () => {});
    showCard(warehouse, onConfirm);
    await userEvent.click(screen.getByRole('radio', { name: 'Remove' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Message to the owner (required)' }), 'Please fix it.');
    await userEvent.click(
      screen.getByRole('button', { name: 'Review decision for Warehouse Supervisor · Sample Logistics LLC' }),
    );
    const reason = screen.getByRole('textbox', { name: 'Reason (required, shown to the owner)' });
    expect(reason.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(reason);
    expect(reason.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText('Write why, in a sentence the owner can read.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('with both filled, Confirm applies it', async () => {
    const onConfirm = vi.fn(async () => {});
    showCard(warehouse, onConfirm);
    await userEvent.click(screen.getByRole('radio', { name: 'Remove' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Message to the owner (required)' }), 'Please fix it.');
    await userEvent.type(screen.getByRole('textbox', { name: 'Reason (required, shown to the owner)' }), 'A photo.');
    await userEvent.click(screen.getByRole('button', { name: /^Review decision/ }));
    const dialog = screen.getByRole('dialog', { name: 'Remove Warehouse Supervisor · Sample Logistics LLC?' });
    expect(dialog.textContent).toContain('Nothing is deleted');
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('"Ask for a fix" previews the email to the owner, then Confirm applies it', async () => {
    const onConfirm = vi.fn(async () => {});
    showCard(warehouse, onConfirm);
    await userEvent.click(screen.getByRole('radio', { name: 'Ask for a fix' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Message to the owner (required)' }), 'Please fix it.');
    await userEvent.type(screen.getByRole('textbox', { name: 'Reason (required, shown to the owner)' }), 'A photo.');
    await userEvent.click(screen.getByRole('button', { name: /^Review decision/ }));
    const dialog = screen.getByRole('dialog', {
      name: 'Ask the owner to fix Warehouse Supervisor · Sample Logistics LLC?',
    });
    expect(dialog.textContent).toContain('The owner is emailed your message and reason.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

describe('Scenario: No problem', () => {
  it('needs no message or reason: the preview opens at once, and Confirm applies it', async () => {
    const onConfirm = vi.fn(async () => {});
    showCard({ ...warehouse, flags: [{ rule: 'pay' }] }, onConfirm);
    await userEvent.click(screen.getByRole('radio', { name: 'No problem' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Review decision/ }));
    const dialog = screen.getByRole('dialog', { name: 'No problem with Warehouse Supervisor · Sample Logistics LLC?' });
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

const appeal: AppealItem = {
  ...warehouse,
  decisionId: '0190d4a2-0000-7000-8000-0000000005f1',
  flags: [],
  decision: 'removed',
  reason: 'States an age limit of 30',
  explanation: 'The age limit was removed on 20 Nov',
  decidedOn: '18 Nov 2026',
  appealedOn: '21 Nov 2026',
  leaveToAnother: false,
};

type QueueProps = { items?: QueueItem[]; appeals?: AppealItem[]; done?: boolean };
function Queue({ items = [warehouse], appeals = [appeal], done = false }: QueueProps) {
  const [filter, setFilter] = useState<ModerationFilter>('all');
  return (
    <ModerationQueue
      items={items}
      appeals={appeals}
      filter={filter}
      onFilterChange={setFilter}
      done={done}
      renderItem={(item) => <p>listing: {item.title}</p>}
      renderAppeal={(item) => <p>appeal: {item.title}</p>}
    />
  );
}
const tabs = () => screen.getAllByRole('radio').map((radio) => radio.closest('label')?.textContent);

describe('The queue lists listings and appeals, and nothing about portfolios (dropped, 28 Dec 2026)', () => {
  it('counts each, and each tab shows its own', async () => {
    render(
      <IntlProvider {...intl}>
        <Queue />
      </IntlProvider>,
    );
    expect(tabs()).toEqual(['All 2', 'Job listings 1', 'Appeals 1']);
    expect(
      screen.getByText('Showing 2 of 2. Owners are told the decision and the reason, and can appeal.'),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: /Appeals/ }));
    expect(screen.queryByText(/^listing:/)).toBeNull();
    expect(screen.getByText(/^appeal:/)).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: /Job listings/ }));
    expect(screen.getByText(/^listing:/)).toBeTruthy();
    expect(screen.queryByText(/^appeal:/)).toBeNull();
  });

  it('an empty queue says nothing is waiting, with each tab counted as 0', () => {
    render(
      <IntlProvider {...intl}>
        <Queue items={[]} appeals={[]} />
      </IntlProvider>,
    );
    expect(screen.getByText('Nothing is waiting for a decision.')).toBeTruthy();
    expect(tabs()).toEqual(['All 0', 'Job listings 0', 'Appeals 0']);
  });

  it('says a decision was recorded, once one was', () => {
    render(
      <IntlProvider {...intl}>
        <Queue done />
      </IntlProvider>,
    );
    expect(screen.getByText('Decision recorded.')).toBeTruthy();
  });
});

function AppealCard({ item, onConfirm }: { item: AppealItem; onConfirm: () => Promise<void> }) {
  const [outcome, setOutcome] = useState<AppealDecisionView['outcome']>(null);
  const [reason, setReason] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [open, setOpen] = useState(false);
  const errors = { outcome: outcome === null, reason: !reason.trim() };
  return (
    <AppealDecision
      item={item}
      emailOn
      view={{
        outcome,
        onOutcomeChange: setOutcome,
        reason,
        onReasonChange: setReason,
        errors: reviewed ? errors : { outcome: false, reason: false },
        open,
        onOpenChange: (next) => {
          setReviewed(true);
          setOpen(next && !errors.outcome && !errors.reason);
        },
        onConfirm,
      }}
    />
  );
}
const showAppeal = (item: AppealItem, onConfirm = vi.fn(async () => {})) =>
  render(
    <IntlProvider {...intl}>
      <AppealCard item={item} onConfirm={onConfirm} />
    </IntlProvider>,
  );

describe('Scenario: The owner appeals a decision (AIV-P5-062)', () => {
  it('the card is marked "Appeal" and shows the first decision, its reason and the explanation', () => {
    showAppeal(appeal);
    const card = screen.getByRole('region', { name: 'Warehouse Supervisor · Sample Logistics LLC' });
    for (const words of [
      'Appeal',
      'Removed, 18 Nov 2026',
      'States an age limit of 30',
      'The age limit was removed on 20 Nov',
      'No rule matches the job as it reads now.',
    ])
      expect(within(card).getByText(words)).toBeTruthy();
  });

  it('a decision needs an outcome and a reason, then Confirm applies it', async () => {
    const onConfirm = vi.fn(async () => {});
    showAppeal(appeal, onConfirm);
    const review = screen.getByRole('button', { name: /^Review decision/ });
    await userEvent.click(review);
    expect(screen.getByText('Choose a decision.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'No problem' }));
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Reason (required, shown to the owner)' }),
      'Age limit removed',
    );
    await userEvent.click(review);
    const dialog = screen.getByRole('dialog', { name: /^Accept the appeal about Warehouse Supervisor/ });
    expect(dialog.textContent).toContain(
      'The listing goes back on the candidate site, unless the job is closed or past its closing day',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('the operator who made the first decision leaves it to another one', () => {
    showAppeal({ ...appeal, leaveToAnother: true });
    expect(screen.getByText(/^Another operator decides this appeal/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
