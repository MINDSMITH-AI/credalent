// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { resultsText, type PackResultsData } from '@credalent/notifications';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailResults, SentResults } from '@/features/decision-pack/components/EmailResults.tsx';
import type { ClientLinks } from '@/features/decision-pack/domain/pack.ts';
import { useResultsController } from '@/features/decision-pack/hooks/useResultsController.ts';

// AIV-P1-306: "Email the results" with its controller; the server actions, the clipboard and the router are faked. What
// the server checks is results.test.ts and tests/integration/src/pack-results.test.ts. Synthetic cast only.
const fake = vi.hoisted(() => ({
  previewResults: vi.fn(),
  sendResults: vi.fn(),
  copyResults: vi.fn(),
  write: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: fake.refresh }) }));
vi.mock('@/features/decision-pack/services/results.ts', () => ({
  previewResults: fake.previewResults,
  sendResults: fake.sendResults,
  copyResults: fake.copyResults,
}));
vi.mock('@/features/decision-pack/services/clipboard.ts', () => ({ copyWhenReady: fake.write }));

const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const HASSAN = { name: 'Hassan Barakat', email: 'hassan.barakat@example.com' };
const ids = { jobId: id(1), packId: id(2) };
const report = (score = 75): PackResultsData => ({
  title: 'Interview results: Senior AI Engineer',
  recorded: 'Decisions recorded by Ayesha Perera on 7 December 2026',
  people: [
    {
      name: 'Sara Al Qahtani',
      decision: 'Advance to Round 2',
      scores: [`${score} of 100 backed by evidence · up to 100 if claims hold`],
      sections: [{ title: 'Strengths shown by evidence', items: [{ text: 'Built it.', source: 'Source: repo' }] }],
    },
  ],
  closing: ['Ranking orders attention. A person made every decision here.'],
});
const ready = (over: object = {}) => ({
  status: 'ready',
  report: report(),
  digest: 'a'.repeat(64),
  sendId: id(5),
  ...over,
});
const links = (over: Partial<ClientLinks> = {}): ClientLinks => ({
  links: [],
  results: [],
  days: 14,
  expiresAt: new Date('2026-12-18T08:00:00.000Z'),
  outbound: true,
  sender: 'Ayesha Perera',
  workspace: 'Meridian Talent',
  hiringOwner: HASSAN,
  ...over,
});

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => void fake.previewResults.mockResolvedValue(ready()));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function Harness({ value }: { value: ClientLinks }) {
  return <EmailResults view={useResultsController(ids, value)} links={value} />;
}
async function open(value = links()) {
  render(
    <IntlProvider {...intl}>
      <Harness value={value} />
    </IntlProvider>,
  );
  expect(fake.previewResults).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole('button', { name: value.outbound ? 'Email the results' : 'Copy the results' }),
  );
  return screen.getByRole('dialog');
}
const press = (dialog: HTMLElement, name: string) => userEvent.click(within(dialog).getByRole('button', { name }));

describe('Scenario: Preview, confirm, send', () => {
  it('offers the hiring owner first, shows every line of the email and both warnings, and sends nothing yet', async () => {
    const dialog = await open();
    expect(within(dialog).getAllByRole('group')[0]).toBe(
      within(dialog).getByRole('group', { name: 'Hassan Barakat, hiring owner' }),
    );
    const email = within(dialog).getByRole('region', { name: 'The email' });
    for (const line of resultsText(report()).split('\n'))
      expect(email.textContent).toContain(line.replace(/^(- | {2})/, ''));
    expect(email.textContent).toContain('Subject: Interview results: Senior AI Engineer');
    expect(email.textContent).toContain('Replies go to Ayesha Perera.');
    expect(dialog.textContent).toContain('You cannot unsend this email.');
    expect(fake.sendResults).not.toHaveBeenCalled();
  });

  it('offers up to 9 more people', async () => {
    const dialog = await open();
    for (let i = 0; i < 9; i += 1) await press(dialog, 'Add another person');
    expect(within(dialog).getByRole('group', { name: 'Person 10' })).toBeDefined();
    expect(within(dialog).queryByRole('button', { name: 'Add another person' })).toBeNull();
  });

  it('a double click sends once: the digest, the send id and the people, never the report', async () => {
    fake.sendResults.mockResolvedValue({ status: 'sent' });
    const dialog = await open();
    // Two presses of their own, before the answer: a double click's second never gets this far (AIV-P1-767).
    const sendButton = within(dialog).getByRole('button', { name: 'Send email' });
    fireEvent.click(sendButton);
    fireEvent.click(sendButton);
    await act(async () => {});
    expect(fake.sendResults).toHaveBeenCalledExactlyOnceWith({
      ...ids,
      digest: 'a'.repeat(64),
      sendId: id(5),
      recipients: [HASSAN],
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fake.refresh).toHaveBeenCalledOnce();
  });
});

describe('Scenario Outline: Nothing is sent', () => {
  it.each([
    ['notDecided', 'Record the decisions first.'],
    ['rawData', 'This pack quotes a contact detail or a file link, so it cannot be shared.'],
  ])('a preview refused as %s says why, with no report and Send disabled', async (error, message) => {
    fake.previewResults.mockResolvedValue({ status: 'error', error });
    const dialog = await open();
    expect(within(dialog).getByRole('alert').textContent).toBe(message);
    expect(within(dialog).getByRole('button', { name: 'Send email' })).toHaveProperty('disabled', true);
  });

  it('a pack that changed sends nothing and shows its new preview; the next confirm sends that one', async () => {
    const dialog = await open();
    fake.sendResults.mockResolvedValueOnce({ status: 'error', error: 'changed' });
    fake.previewResults.mockResolvedValue(ready({ report: report(81), digest: 'b'.repeat(64), sendId: id(6) }));
    await press(dialog, 'Send email');
    expect(within(dialog).getByRole('alert').textContent).toBe('The pack changed. Check the email again.');
    expect(dialog.textContent).toContain('81 of 100 backed by evidence');
    fake.sendResults.mockResolvedValue({ status: 'sent' });
    await press(dialog, 'Send email');
    // A changed report is a new send.
    expect(fake.sendResults).toHaveBeenLastCalledWith(
      expect.objectContaining({ digest: 'b'.repeat(64), sendId: id(6) }),
    );
  });

  // AIV-P1-767: the pack changed and the new preview loads before the second click: it is read before anything goes.
  // SAFETY: mutation check: the card took a double click's second press -> this test failed (the changed pack was sent)
  it('a double click on "Send email" for a changed pack shows the new preview and sends nothing more', async () => {
    const dialog = await open();
    fake.sendResults.mockResolvedValueOnce({ status: 'error', error: 'changed' });
    fake.previewResults.mockResolvedValue(ready({ report: report(81), digest: 'b'.repeat(64), sendId: id(6) }));
    fake.sendResults.mockResolvedValue({ status: 'sent' });
    await userEvent.dblClick(within(dialog).getByRole('button', { name: 'Send email' }));
    expect(dialog.textContent).toContain('81 of 100 backed by evidence');
    expect(fake.sendResults).toHaveBeenCalledTimes(1);
  });

  it('an address listed twice is named on its row, and a failed send keeps the dialog with what was typed', async () => {
    const dialog = await open();
    await press(dialog, 'Add another person');
    const person = within(dialog).getByRole('group', { name: 'Person 2' });
    await userEvent.type(within(person).getByRole('textbox', { name: 'Name' }), 'Hassan again');
    const email = within(person).getByRole('textbox', { name: 'Email' });
    await userEvent.type(email, 'HASSAN.barakat@example.com');
    await press(dialog, 'Send email');
    expect(within(person).getByRole('alert').textContent).toBe('This address is already listed.');
    expect(fake.sendResults).not.toHaveBeenCalled();

    await userEvent.clear(email);
    await userEvent.type(email, 'panel.lead@example.com');
    fake.sendResults.mockResolvedValue({ status: 'error', error: 'failed' });
    await press(dialog, 'Send email');
    expect(within(dialog).getByRole('alert').textContent).toBe('That did not go through.');
    expect(email).toHaveProperty('value', 'panel.lead@example.com');
  });
});

describe('A send with no answer', () => {
  // SAFETY: mutation check: let the rejection reach the card as `failed` -> this test failed ("Nothing was sent")
  it('never says nothing was sent: it reads the list of sends again, and trying again reuses the send id', async () => {
    const dialog = await open();
    fake.sendResults.mockRejectedValueOnce(new Error('offline'));
    await press(dialog, 'Send email');
    expect(within(dialog).getByRole('alert').textContent).toBe(
      'We could not confirm this send. It may have gone. Close this and check “Results emailed” before you send again.',
    );
    expect(dialog.textContent).not.toContain('Nothing was sent');
    expect(fake.refresh).toHaveBeenCalledOnce();
    fake.sendResults.mockResolvedValue({ status: 'sent' });
    await press(dialog, 'Send email');
    const [first, second] = fake.sendResults.mock.calls.map(([input]) => input);
    expect(second).toEqual(first);
    expect(fake.previewResults).toHaveBeenCalledOnce();
  });

  // SAFETY: mutation check: kept the first send id for the changed report -> this test failed (the server would skip
  // everyone the first try reached, and the dialog say the new report was sent)
  // SAFETY: mutation check: took each preview’s own send id -> this test failed (the first report sent twice)
  it('a pack that changed after it is a new send, beside the warning; the first report again keeps its send id', async () => {
    const changed = { status: 'error', error: 'changed' };
    const earlier =
      'An earlier send could not be confirmed and may have gone. Close this and check “Results emailed” before you send again.';
    const alerts = () =>
      within(dialog)
        .getAllByRole('alert')
        .map((a) => a.textContent);
    const dialog = await open();
    fake.sendResults.mockRejectedValueOnce(new Error('offline'));
    await press(dialog, 'Send email');
    expect(alerts()).not.toContain(earlier);
    fake.sendResults.mockResolvedValue(changed);
    fake.previewResults.mockResolvedValueOnce(ready({ report: report(81), digest: 'b'.repeat(64), sendId: id(6) }));
    await press(dialog, 'Send email');
    expect(alerts()).toEqual(['The pack changed. Check the email again.', earlier]);
    // It changes back before the new one leaves.
    fake.previewResults.mockResolvedValueOnce(ready({ sendId: id(7) }));
    await press(dialog, 'Send email');
    expect(alerts()).toContain(earlier);
    fake.sendResults.mockResolvedValue({ status: 'sent' });
    await press(dialog, 'Send email');
    expect(fake.sendResults.mock.calls.map(([input]) => [input.digest[0], input.sendId])).toEqual([
      ['a', id(5)],
      ['a', id(5)],
      ['b', id(6)],
      ['a', id(5)],
    ]);
  });

  // SAFETY: mutation check: opened with the map of the last opening and kept it on success -> this test failed (the third
  // send reused the first id, so the server would skip everyone and the dialog say it was sent)
  it('once a retry is confirmed, opening again is a new send of the same report, with no warning', async () => {
    fake.sendResults.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ status: 'sent' });
    const first = await open();
    await press(first, 'Send email');
    await press(first, 'Send email');
    expect(screen.queryByRole('dialog')).toBeNull();
    // Their email bounced: the same report goes to them again.
    fake.previewResults.mockResolvedValue(ready({ sendId: id(9) }));
    await userEvent.click(screen.getByRole('button', { name: 'Email the results' }));
    const again = screen.getByRole('dialog');
    expect(within(again).queryByRole('alert')).toBeNull();
    await press(again, 'Send email');
    expect(fake.sendResults.mock.calls.map(([input]) => input.sendId)).toEqual([id(5), id(5), id(9)]);
  });

  it('a refusal (403) is an answer: nothing was sent', async () => {
    const dialog = await open();
    fake.sendResults.mockRejectedValue(Object.assign(new Error(), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' }));
    await press(dialog, 'Send email');
    expect(within(dialog).getByRole('alert').textContent).toBe('That did not go through.');
    expect(fake.refresh).not.toHaveBeenCalled();
  });
});

describe('Scenario: Email is off in the pilot', () => {
  const off = links({ outbound: false });
  beforeEach(() => {
    fake.copyResults.mockResolvedValue({ status: 'copied', text: resultsText(report()) });
  });

  it('offers "Copy report", no recipients and no send, and copies the text the server gave out', async () => {
    const copied: string[] = [];
    fake.write.mockImplementation(async (text: Promise<string>) => void copied.push(await text));
    const dialog = await open(off);
    expect(within(dialog).queryByRole('button', { name: 'Send email' })).toBeNull();
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    await press(dialog, 'Copy report');
    expect(fake.copyResults).toHaveBeenCalledExactlyOnceWith({ ...ids, digest: 'a'.repeat(64) });
    expect(copied).toEqual([resultsText(report())]);
    expect(within(dialog).getByRole('status').textContent).toBe('Report copied.');
    expect(fake.sendResults).not.toHaveBeenCalled();
  });

  it('a clipboard the browser refuses says so; a changed pack copies nothing and reloads', async () => {
    fake.write.mockRejectedValue(new Error('NotAllowedError'));
    const dialog = await open(off);
    await press(dialog, 'Copy report');
    expect(within(dialog).getByRole('alert').textContent).toMatch(/^The report was not copied\./);
    fake.copyResults.mockResolvedValue({ status: 'error', error: 'changed' });
    fake.write.mockImplementation(async (text: Promise<string>) => void (await text));
    await press(dialog, 'Copy report');
    expect(within(dialog).getByRole('alert').textContent).toBe('The pack changed. Check the email again.');
    expect(fake.previewResults).toHaveBeenCalledTimes(2);
  });
});

describe('Scenario: An email that does not arrive', () => {
  it('reads "Not delivered" with an icon for that person only', () => {
    const at = new Date('2026-12-07T08:00:00.000Z');
    render(
      <IntlProvider {...intl}>
        <SentResults
          results={[
            { id: 'a', name: 'Hassan Barakat', at, status: 'notDelivered' },
            { id: 'b', name: 'Panel lead', at, status: 'sent' },
            { id: 'c', name: 'CPO, Payments', at, status: 'sending' },
            { id: 'd', name: 'Head of People', at, status: 'unknown' },
          ]}
        />
      </IntlProvider>,
    );
    const items = within(screen.getByRole('region', { name: 'Results emailed' })).getAllByRole('listitem');
    expect(items.map((item) => [item.textContent, item.querySelector('svg') !== null])).toEqual([
      ['Hassan Barakat · 7 December 2026Not delivered', true],
      ['Panel lead · 7 December 2026Sent', false],
      ['CPO, Payments · 7 December 2026Sending', false],
      ['Head of People · 7 December 2026Status not available', false],
    ]);
  });
});
