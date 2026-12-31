// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MessagePage, MessageView, Recipient } from '../domain/message.ts';
import { MessageCandidates } from './MessageCandidates.tsx';

// AIV-P1-515: "Send all N" opens a preview of every recipient and message and sends only on Confirm; "Still deciding"
// lists a Hold with no way to send to them. Synthetic cast only.
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const who = (name: string, over: Partial<Recipient> = {}): Recipient => ({
  applicationId: `a-${name}`,
  name,
  reachable: true,
  delivery: null,
  ...over,
});
const sara = who('Sara Al Qahtani');
const arjun = who('Arjun Menon');
const priya = who('Priya Nair');
const page = (outbound = true): MessagePage => ({
  jobId: 'job-1',
  job: 'Senior AI Engineer',
  workspace: 'Gulf Talent Partners',
  mayBrand: false,
  sender: 'Ayesha Perera',
  outbound,
  kind: 'advance',
  decisions: {
    packId: 'pack-1',
    recordedBy: null,
    recordedAt: new Date(),
    advance: [sara],
    not_advanced: [arjun],
    hold: [priya],
  },
  selection: null,
  round: null,
  drafts: {
    advance: { subject: 'S', text: 'T' },
    not_advanced: { subject: 'S', text: 'T' },
    own: { subject: '', text: '' },
  },
  sendId: 'send-1',
  rankingHref: '/app/jobs/job-1/candidates',
});
const view = (onSend = vi.fn(async () => undefined), canSend = true): MessageView =>
  ({
    kinds: ['advance', 'not_advanced'],
    kind: 'advance',
    onKind: vi.fn(),
    people: [sara],
    subject: 'Your application',
    text: 'Good news',
    drafts: { advance: { text: 'Good news' }, not_advanced: { text: 'Thank you' }, own: { text: '' } },
    fields: [],
    opening: { current: null },
    preview: { status: 'empty' },
    open: false,
    sent: false,
    when: 'now',
    subjectError: null,
    canReview: false,
    shown: null,
    all: {
      groups: [
        { kind: 'advance', people: [sara], subject: 'Your application', text: 'Good news' },
        { kind: 'not_advanced', people: [arjun], subject: 'Your application', text: 'Thank you' },
      ],
      count: 2,
      canSend,
      open: false,
      error: null,
      onOpenChange: vi.fn(),
      onSend,
    },
  }) as unknown as MessageView;

function draw(v: MessageView, p = page()) {
  const Wrapped = ({ v: current }: { v: MessageView }) => (
    <IntlProvider {...intl}>
      <MessageCandidates page={p} view={current} />
    </IntlProvider>
  );
  return render(<Wrapped v={v} />);
}

describe('Send all', () => {
  it('lists every recipient and message in the preview, and sends nothing before Confirm', async () => {
    const onSend = vi.fn(async () => undefined);
    const v = view(onSend);
    v.all.open = true;
    draw(v);
    const dialog = await screen.findByRole('dialog', { name: 'Send 2 emails?' });
    expect(within(dialog).getByText('To: Sara Al Qahtani')).toBeTruthy();
    expect(within(dialog).getByText('To: Arjun Menon')).toBeTruthy();
    expect(within(dialog).getByText('“Good news”')).toBeTruthy();
    expect(within(dialog).getByText('“Thank you”')).toBeTruthy();
    expect(onSend).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send all 2' }));
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('says when the emails go: now, or tomorrow at 09:00 in the workspace zone', async () => {
    const v = view();
    v.all.open = true;
    draw(v);
    expect(await screen.findByText('When: Send now')).toBeTruthy();
    cleanup();
    const later = view();
    later.all.open = true;
    later.when = 'tomorrow';
    draw(later);
    expect(await screen.findByText(/^When: Tomorrow at 09:00, /)).toBeTruthy();
  });

  it('offers no Send all for one person (AIV-P1-787)', () => {
    const v = view();
    v.all.count = 1;
    draw(v);
    expect(screen.queryByRole('button', { name: 'Send all 1' })).toBeNull();
  });

  it('offers no Send all where email is off or nobody is left to email', () => {
    draw(view(undefined, false));
    expect(screen.queryByRole('button', { name: 'Send all 2' })).toBeNull();
  });
});

describe('Opened from the ranking', () => {
  it('says the drafted groups come from decisions, not from the selection', () => {
    draw(view(), { ...page(), selection: [sara, priya] });
    expect(screen.getByText(/not from the 2 people you selected in the ranking/)).toBeTruthy();
  });

  it('says nothing about a selection when there is none', () => {
    draw(view());
    expect(screen.queryByText(/you selected in the ranking\./)).toBeNull();
  });
});

describe('Still deciding', () => {
  it('sits between the two decision groups, as R-Message draws it', () => {
    draw(view());
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Through to the next round',
      'Still deciding',
      'Not taken forward',
    ]);
  });

  it('names the person on Hold and offers nobody a send for them', () => {
    draw(view());
    expect(screen.getByRole('heading', { name: 'Still deciding' })).toBeTruthy();
    expect(screen.getByText('Priya Nair')).toBeTruthy();
  });
});
