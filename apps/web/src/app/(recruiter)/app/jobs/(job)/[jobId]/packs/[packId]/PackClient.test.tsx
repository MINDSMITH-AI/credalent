// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PackPage } from '@/features/decision-pack/domain/pack.ts';
import { PackClient } from './PackClient.tsx';

// AIV-P2-012: "Record the decision" on the pack, with its controller; the server action and the router are faked. The
// recorder’s authority and the stored decisions are proven against PostgreSQL in tests/integration. Synthetic cast.
const fake = vi.hoisted(() => ({ record: vi.fn(), hire: vi.fn(), hold: vi.fn(), refresh: vi.fn() }));
vi.mock('@/features/decision-pack/services/recordDecisions.ts', () => ({ recordDecisions: fake.record }));
vi.mock('@/features/decision-pack/services/decideHold.ts', () => ({ decideHold: fake.hold }));
vi.mock('@/features/decision-pack/services/recordHire.ts', () => ({ recordHire: fake.hire }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: fake.refresh }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const [JOB, PACK, SARA, ARJUN, HUDA] = [id(1), id(2), id(21), id(22), id(23)];
const NAMES = ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori'];
const WHY = 'Strong on the two heaviest competencies.';
const HUDA_WHY = 'Mandatory product judgement evidence requested first.';
const ARJUN_WHY = 'Retrieval evidence is short of the level needed.';
const decidedAt = new Date('2026-11-18T09:30:00.000Z');
beforeEach(() => fake.record.mockResolvedValue({ ok: true, decidedAt }));

const pack = (over: Partial<PackPage> = {}): PackPage => ({
  jobId: JOB,
  packId: PACK,
  name: 'Round 2 shortlist',
  job: 'Senior AI Engineer',
  client: null,
  preparedAt: new Date('2026-11-17T08:00:00.000Z'),
  rubricVersion: 2,
  role: null,
  members: [SARA, ARJUN, HUDA].map((candidateId, i) => ({
    candidateId,
    name: NAMES[i] ?? null,
    backedScore: 68,
    upperBound: 84,
    added: null,
    // Credalent recommends advancing Sara: it must not pre-select her decision.
    summary: {
      status: 'ready',
      summary: {
        strengths: [],
        risks: [],
        round1: null,
        recommendation: { action: 'advance', focus: null, citations: [] },
      },
    },
    decision: null,
    mayHire: false,
    findings: [],
    countsInterviews: false,
    facts: null,
    scorecards: [],
    early: [],
    now: null,
  })),
  others: 2,
  mayDecide: true,
  note: null,
  mayPrepare: false,
  decided: null,
  hires: [],
  nextRound: { n: 2, name: null },
  ...over,
});
const show = (page: PackPage) =>
  render(
    <IntlProvider {...intl}>
      <PackClient pack={page} />
    </IntlProvider>,
  );
const group = (name: string) => screen.getByRole('radiogroup', { name: `Your decision for ${name}` });
const choose = (name: string, option: string) =>
  userEvent.click(within(group(name)).getByRole('radio', { name: option }));

describe('Scenario: Record decisions', () => {
  it('nothing is chosen at first, even where Credalent recommends advancing', () => {
    show(pack());
    for (const name of NAMES)
      expect(
        within(group(name))
          .getAllByRole('radio')
          .map((r) => (r as HTMLInputElement).checked),
      ).toEqual([false, false, false]);
  });

  // AIV-P1-287: with no next round the preview never names the Round 2 stage, so it cannot contradict the label.
  it('no next round: "Advance to the next stage", previewed as joining the shortlist for the next stage', async () => {
    show({ ...pack(), nextRound: null });
    for (const name of NAMES) await choose(name, 'Advance to the next stage');
    await userEvent.click(screen.getByRole('button', { name: 'Record decisions' }));
    const preview = screen.getByRole('dialog', { name: 'Preview: record 3 decisions' });
    expect(
      within(preview).getAllByText('Advance to the next stage. They join the shortlist for the next stage.'),
    ).toHaveLength(3);
  });

  // SAFETY: mutation check: onRecord opened the preview without the undecided() check -> this test failed (preview shown)
  it('Scenario: Every candidate needs a choice: nothing for Huda, "Record decisions" says so and records nothing', async () => {
    show(pack());
    await choose('Sara Al Qahtani', 'Advance to Round 2');
    await choose('Arjun Menon', 'Advance to Round 2');
    await userEvent.click(screen.getByRole('button', { name: 'Record decisions' }));
    expect(screen.getByRole('alert').textContent).toBe('Choose a decision for Huda Al Mansoori');
    expect(group('Huda Al Mansoori').getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByRole('dialog', { name: /^Preview/ })).toBeNull();
    expect(fake.record).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped `|| Boolean(record?.recordedAt)` from readOnly in DecisionPack -> this test failed (choices editable before the refresh)
  it('advance for all three, previewed with each stage and a reason for each, then recorded once on Confirm', async () => {
    const { rerender } = show(pack());
    for (const name of NAMES) await choose(name, 'Advance to Round 2');
    await userEvent.click(screen.getByRole('button', { name: 'Record decisions' }));
    const preview = screen.getByRole('dialog', { name: 'Preview: record 3 decisions' });
    expect(within(preview).getAllByText('Advance to Round 2. The stage becomes Round 2 shortlist.')).toHaveLength(3);
    // One primary button in view: "Record decisions" gives way to the preview’s Confirm.
    expect(screen.queryByRole('button', { name: 'Record decisions' })).toBeNull();
    const confirm = within(preview).getByRole('button', { name: 'Record 3 decisions' });
    // AIV-P1-272: each candidate has their own reason field; the starting reason is copied only on request, and only
    // into the reasons still empty. AIV-P1-172 "Give a reason waits for the person": no error on opening.
    const reason = (name: string) => within(preview).getByRole('textbox', { name: `Reason for ${name}` });
    expect(NAMES.map((name) => (reason(name) as HTMLTextAreaElement).value)).toEqual(['', '', '']);
    expect(within(preview).queryByRole('alert')).toBeNull();
    await userEvent.type(reason('Huda Al Mansoori'), HUDA_WHY);
    await userEvent.type(
      within(preview).getByRole('textbox', { name: 'Starting reason for everyone (optional)' }),
      WHY,
    );
    expect((reason('Sara Al Qahtani') as HTMLTextAreaElement).value).toBe('');
    // SAFETY: mutation check: dropped the missing-reason return from onConfirm -> this test failed (recorded with no reason)
    await userEvent.click(confirm);
    expect(
      within(preview)
        .getAllByRole('alert')
        .map((alert) => alert.textContent),
    ).toEqual(['Give a reason for Sara Al Qahtani', 'Give a reason for Arjun Menon']);
    expect(reason('Sara Al Qahtani').getAttribute('aria-describedby')).toBe(
      within(preview).getByText('Give a reason for Sara Al Qahtani').id,
    );
    expect(document.activeElement).toBe(reason('Sara Al Qahtani'));
    expect(fake.record).not.toHaveBeenCalled();
    await userEvent.click(within(preview).getByRole('button', { name: 'Copy to each reason' }));
    expect(NAMES.map((name) => (reason(name) as HTMLTextAreaElement).value)).toEqual([WHY, WHY, HUDA_WHY]);
    expect(within(preview).queryByRole('alert')).toBeNull();
    await userEvent.clear(reason('Arjun Menon'));
    await userEvent.type(reason('Arjun Menon'), ARJUN_WHY);
    await userEvent.click(confirm);
    expect(fake.record).toHaveBeenCalledTimes(1);
    expect(fake.record).toHaveBeenCalledWith({
      packId: PACK,
      decisions: [
        { candidateId: SARA, decision: 'advance', reason: WHY },
        { candidateId: ARJUN, decision: 'advance', reason: ARJUN_WHY },
        { candidateId: HUDA, decision: 'advance', reason: HUDA_WHY },
      ],
    });
    // AIV-P1-734: the action's revalidatePath brings the new page; no second read.
    expect(fake.refresh).not.toHaveBeenCalled();
    // Before the page is read again: the confirmation, the choices read-only as recorded, and no way to record twice.
    expect(screen.getByRole('status').textContent).toBe(
      'Decisions recorded by you on 18 November 2026 and added to the audit trail. 3 decision emails are ready. Review and send them Schedule Round 2 interviews',
    );
    // AIV-P2-073: one email per Advance and Do not advance waits on Message candidates; nothing was sent.
    expect(screen.getByRole('link', { name: 'Review and send them' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/message?pack=${PACK}`,
    );
    for (const name of NAMES) {
      const advance = within(group(name)).getByRole('radio', { name: 'Advance to Round 2' });
      expect([(advance as HTMLInputElement).checked, advance.matches(':disabled')]).toEqual([true, true]);
    }
    expect(screen.queryByRole('button', { name: 'Record decisions' })).toBeNull();
    // The page re-reads the decided pack.
    rerender(
      <IntlProvider {...intl}>
        <PackClient
          pack={pack({
            decided: { by: 'Hassan Haddad', at: decidedAt },
            members: pack().members.map((m) => ({ ...m, decision: 'advance' })),
          })}
        />
      </IntlProvider>,
    );
    expect(screen.getByRole('status').textContent).toBe(
      'Decisions recorded by you on 18 November 2026 and added to the audit trail. 3 decision emails are ready. Review and send them Schedule Round 2 interviews',
    );
    expect(screen.getByRole('link', { name: 'Schedule Round 2 interviews' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/interviews`,
    );
  });

  it('do not advance and hold say what happens to the stage; a refused record keeps the preview and says nothing was recorded', async () => {
    fake.record.mockResolvedValue({ ok: false, error: 'failed' });
    show(pack());
    await choose('Sara Al Qahtani', 'Advance to Round 2');
    await choose('Arjun Menon', 'Do not advance');
    await choose('Huda Al Mansoori', 'Hold');
    await userEvent.click(screen.getByRole('button', { name: 'Record decisions' }));
    const preview = screen.getByRole('dialog', { name: 'Preview: record 3 decisions' });
    expect(within(preview).getByText('Do not advance. The stage becomes Not advanced.')).toBeTruthy();
    expect(within(preview).getByText('Hold. The stage stays as it is.')).toBeTruthy();
    await userEvent.type(within(preview).getByRole('textbox', { name: /^Starting reason/ }), WHY);
    await userEvent.click(within(preview).getByRole('button', { name: 'Copy to each reason' }));
    await userEvent.click(within(preview).getByRole('button', { name: 'Record 3 decisions' }));
    expect(within(preview).getByRole('alert').textContent).toBe('That did not go through.');
    expect(fake.refresh).not.toHaveBeenCalled();
  });
});

describe('Scenario: Who may record (AIV-P1-217)', () => {
  it('a hiring owner or an interviewer sees the choices read-only with the reason, and no way to record', () => {
    show(pack({ mayDecide: false }));
    for (const name of NAMES)
      expect(
        within(group(name))
          .getAllByRole('radio')
          .every((r) => r.matches(':disabled')),
      ).toBe(true);
    expect(screen.getByText('Only the job’s recruiters and admins can record decisions.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record decisions' })).toBeNull();
  });

  it('a recruiter or an admin, on a job with or without a hiring owner, gets the choices directly, with no "Record decisions yourself"', () => {
    show(pack());
    expect(screen.getByRole('button', { name: 'Record decisions' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record decisions yourself' })).toBeNull();
  });
});

describe('Scenario: Already decided', () => {
  it('reopened, the decisions are read-only, each shown, with who recorded them and when', () => {
    show(
      pack({
        decided: { by: 'Hassan Haddad', at: decidedAt },
        members: pack().members.map((m, i) => ({ ...m, decision: i === 1 ? 'do_not_advance' : 'advance' })),
      }),
    );
    const arjun = within(group('Arjun Menon')).getByRole('radio', { name: 'Do not advance' }) as HTMLInputElement;
    expect([arjun.checked, arjun.matches(':disabled')]).toEqual([true, true]);
    expect(
      (within(group('Sara Al Qahtani')).getByRole('radio', { name: 'Advance to Round 2' }) as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      screen.getByText(/^Decisions recorded by Hassan Haddad on 18 November 2026 and added to the audit trail\./),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record decisions' })).toBeNull();
  });
});

// AIV-P2-073: the line counts the decision emails still unsent; once every one is queued, it says they were sent.
const reopened = (emailed: string[], notDelivered: string[] = [], scheduled: string[] = []) =>
  show(
    pack({
      decided: { by: 'Hassan Haddad', at: decidedAt },
      members: pack().members.map((m, i) => ({ ...m, decision: i === 1 ? 'do_not_advance' : 'advance' })),
      emailed,
      notDelivered,
      scheduled,
    }),
  );

describe('Scenario: The pack points to the drafts', () => {
  it('counts only the people with no decision email yet', () => {
    reopened([SARA, ARJUN]);
    expect(screen.getByText(/1 decision email is ready\./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Review and send it' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/message?pack=${PACK}`,
    );
  });

  it('says they were sent once nobody is left, with no link to send again', () => {
    reopened([SARA, ARJUN, HUDA]);
    expect(screen.getByText(/Decision emails sent to 3 people\./)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Review and send/ })).toBeNull();
    expect(screen.queryByText(/not delivered/)).toBeNull();
  });

  it('counts a failed or bounced email as not delivered, never as sent, with a link to see who', () => {
    reopened([SARA, ARJUN, HUDA], [ARJUN]);
    expect(screen.getByText(/Decision emails sent to 2 people\. 1 decision email may not have arrived\./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See who' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/message?pack=${PACK}`,
    );
  });

  // AIV-P2-075: an email scheduled for tomorrow has not gone, so it is never called sent.
  it('says which are scheduled and which were sent', () => {
    reopened([SARA, ARJUN, HUDA], [], [ARJUN, HUDA]);
    expect(screen.getByText(/Decision emails scheduled for 2 people\. Decision email sent to 1 person\./)).toBeTruthy();
    expect(screen.queryByText(/is ready|are ready/)).toBeNull();
  });
});

// AIV-P2-032: "Record the hire" once the pack is decided.
const decided = (over: Partial<PackPage> = {}) =>
  pack({
    decided: { by: 'Hassan Al Amiri', at: decidedAt },
    members: pack().members.map((m, i) => ({ ...m, decision: i === 0 ? 'advance' : 'hold' })),
    ...over,
  });

describe('Scenario: Recording a hire makes the metric observed', () => {
  it('the recruiter records Sara hired after a preview with a reason, by keyboard', async () => {
    fake.hire.mockResolvedValue({ ok: true });
    show(decided());
    const user = userEvent.setup();
    // Only the advanced member is offered; nothing is recorded before the confirm.
    expect(screen.queryByRole('button', { name: 'Record hire for Arjun Menon' })).toBeNull();
    screen.getByRole('button', { name: 'Record hire for Sara Al Qahtani' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByText('Preview: record Sara Al Qahtani as hired')).toBeTruthy();
    expect(fake.hire).not.toHaveBeenCalled();
    // AIV-P1-290: the reason starts from an editable default; the person replaces it.
    const reason = screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Reason, recorded in the audit trail with the hire',
    });
    expect(reason.value).toBe('Hired for Senior AI Engineer');
    await user.clear(reason);
    await user.keyboard('Offer accepted after Round 2.');
    await user.click(screen.getByRole('button', { name: 'Record hire' }));
    expect(fake.hire).toHaveBeenCalledWith({
      packId: PACK,
      candidateId: SARA,
      reason: 'Offer accepted after Round 2.',
    });
    // AIV-P1-734: the action's revalidatePath brings the new page; no second read.
    expect(fake.refresh).not.toHaveBeenCalled();
  });

  it('a recorded hire reads who recorded it and when', () => {
    show(decided({ hires: [{ candidateId: SARA, by: 'Hassan Al Amiri', at: decidedAt }] }));
    expect(screen.getByText('Sara Al Qahtani: hired. Recorded by Hassan Al Amiri on 18 November 2026.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Record hire/ })).toBeNull();
  });

  it('a hiring owner or an interviewer reads it only', () => {
    show(decided({ mayDecide: false }));
    expect(screen.getByText('Only the job’s recruiters and admins can record a hire.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Record hire/ })).toBeNull();
  });
});

const heldPack = (over: Partial<PackPage> = {}) =>
  pack({
    decided: { by: 'Hassan Haddad', at: decidedAt },
    members: pack().members.map((m, i) => ({ ...m, decision: i === 2 ? 'hold' : 'advance' })),
    ...over,
  });

describe('Scenario: A Hold becomes a final decision (AIV-P1-515)', () => {
  it('only the held candidate, only for who may decide; nothing is preselected and Confirm alone records it', async () => {
    fake.hold.mockResolvedValue({ ok: true });
    show(heldPack());
    expect(screen.getAllByRole('button', { name: /^Decide the hold for/ })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Decide the hold for Huda Al Mansoori' }));
    const preview = screen.getByRole('dialog', { name: 'Preview: change Huda Al Mansoori from Hold' });
    const radios = within(preview).getAllByRole('radio') as HTMLInputElement[];
    expect(radios.map((r) => r.checked)).toEqual([false, false]);
    const confirm = within(preview).getByRole('button', { name: 'Record decision' });
    await userEvent.click(confirm);
    expect(within(preview).getAllByRole('alert')).toHaveLength(2);
    expect(fake.hold).not.toHaveBeenCalled();
    await userEvent.click(within(preview).getByRole('radio', { name: 'Advance to Round 2' }));
    await userEvent.type(within(preview).getByRole('textbox', { name: 'Reason for Huda Al Mansoori' }), WHY);
    await userEvent.click(confirm);
    expect(fake.hold).toHaveBeenCalledWith({ packId: PACK, candidateId: HUDA, decision: 'advance', reason: WHY });
    // AIV-P1-734: the action's revalidatePath brings the new page; no second read.
    expect(fake.refresh).not.toHaveBeenCalled();
  });

  it('keeps the section and gives it the focus once the last hold is decided (AIV-P1-787)', async () => {
    fake.hold.mockResolvedValue({ ok: true });
    const { rerender } = show(heldPack());
    await userEvent.click(screen.getByRole('button', { name: 'Decide the hold for Huda Al Mansoori' }));
    const preview = screen.getByRole('dialog', { name: 'Preview: change Huda Al Mansoori from Hold' });
    await userEvent.click(within(preview).getByRole('radio', { name: 'Advance to Round 2' }));
    await userEvent.type(within(preview).getByRole('textbox', { name: 'Reason for Huda Al Mansoori' }), WHY);
    await userEvent.click(within(preview).getByRole('button', { name: 'Record decision' }));
    rerender(
      <IntlProvider {...intl}>
        <PackClient pack={heldPack({ members: pack().members.map((m) => ({ ...m, decision: 'advance' })) })} />
      </IntlProvider>,
    );
    expect(screen.getByText('No one is on hold now.')).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.id).toBe('hold-title'));
  });

  it('a reader who may not decide gets no control', () => {
    show(heldPack({ mayDecide: false }));
    expect(screen.queryByRole('button', { name: /^Decide the hold for/ })).toBeNull();
  });
});
