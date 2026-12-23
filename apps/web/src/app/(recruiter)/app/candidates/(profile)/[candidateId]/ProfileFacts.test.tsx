// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import type { StoredPracticalFacts } from '@credalent/intake';
import { chooseOption } from '@credalent/ui/testing';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PracticalFactsPanel } from '@/features/evidence-profile/components/PracticalFactsPanel.tsx';
import type { FactsResult, PracticalFactsData } from '@/features/evidence-profile/domain/practicalFacts.ts';
import { usePracticalFactsController } from '@/features/evidence-profile/hooks/usePracticalFactsController.ts';

// AIV-P2-163: the "Practical facts" panel and its dialog with their controller, plain props in. Synthetic ids only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const APPLICATION = '0190d4a2-0000-7000-9000-000000000021';
const AT = '2026-12-20T09:00:00.000Z';
const STORED: StoredPracticalFacts = {
  applicationId: APPLICATION,
  salary: { minMinor: 3_500_000, maxMinor: 4_000_000, currency: 'AED' },
  negotiable: false,
  noticeDays: 30,
  rightToWork: 'yes',
  location: null,
  canWorkFromJobLocation: null,
  shifts: ['day', 'weekend'],
  sources: {
    salary: { source: 'candidate', by: 'sara', at: AT },
    negotiable: { source: 'candidate', by: 'sara', at: AT },
    noticeDays: { source: 'recruiter', by: 'ayesha', at: AT },
    rightToWork: { source: 'candidate', by: 'sara', at: AT },
    shifts: { source: 'recruiter', by: 'ayesha', at: AT },
  },
};
const data = (over: Partial<PracticalFactsData> = {}): PracticalFactsData => ({
  applicationId: APPLICATION,
  facts: null,
  band: 'not_given',
  canEdit: true,
  ...over,
});

function Facts({ value, save }: { value: PracticalFactsData; save: () => Promise<FactsResult> }) {
  return <PracticalFactsPanel data={value} view={usePracticalFactsController(value, { setPracticalFacts: save })} />;
}
const show = (
  value: PracticalFactsData,
  save: () => Promise<FactsResult> = vi.fn(async () => ({ ok: true }) as const),
) =>
  render(
    <IntlProvider {...intl}>
      <Facts value={value} save={save} />
    </IntlProvider>,
  );
const panel = () => screen.getByRole('region', { name: 'Practical facts' });

describe('PracticalFactsPanel', () => {
  it('Scenario: Nothing given reads plainly, and says it is never part of the score', () => {
    show(data());
    expect(within(panel()).getByText('No practical facts yet. Add them, or ask the candidate.')).toBeTruthy();
    expect(within(panel()).getByText('Not checked by Credalent. Never part of the score.')).toBeTruthy();
    expect(within(panel()).getByRole('button', { name: 'Add practical facts' })).toBeTruthy();
  });

  it('shows each fact with who gave it, "Not given" for the rest, and the salary against the band', () => {
    show(data({ facts: STORED, band: 'within' }));
    const text = panel().textContent;
    expect(text).toContain('Salary expectationAED 35,000 to 40,000 a month · From the candidate');
    expect(text).toContain('NegotiableNo · From the candidate');
    expect(text).toContain('Notice period30 days · From the recruiter');
    expect(text).toContain('Right to work where the job isYes · From the candidate');
    expect(text).toContain('LocationNot given');
    expect(text).toContain('ShiftsDay, Weekend · From the recruiter');
    expect(text).toContain('Against the job’s salary bandWithin the band');
    expect(within(panel()).getByRole('button', { name: 'Edit practical facts' })).toBeTruthy();
  });

  it.each([
    ['above_negotiable', 'Above the band, negotiable'],
    ['above', 'Above the band'],
    ['not_comparable', 'Not comparable'],
    ['no_band', 'No salary band set for this job'],
    ['not_given', 'Not given'],
  ] as const)('the band view %s reads "%s"', (band, words) => {
    show(data({ facts: { ...STORED, noticeDays: 0 }, band }));
    expect(panel().textContent).toContain(`Against the job’s salary band${words}`);
    expect(panel().textContent).toContain('Notice periodAvailable now');
  });

  it('a hiring owner or interviewer reads the facts and gets no button', () => {
    show(data({ facts: STORED, canEdit: false }));
    expect(within(panel()).queryByRole('button')).toBeNull();
    cleanup();
    show(data({ canEdit: false }));
    expect(within(panel()).getByText('No practical facts yet.')).toBeTruthy();
  });
});

describe('The facts dialog', () => {
  it('Scenario: The recruiter records the facts: the salary is sent in minor units', async () => {
    const save = vi.fn(async () => ({ ok: true }) as const);
    show(data(), save);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add practical facts' }));
    const dialog = screen.getByRole('dialog', { name: 'Add practical facts' });
    // One amount (AIV-P1-723): no range is asked.
    expect(within(dialog).queryByLabelText('To')).toBeNull();
    await user.type(within(dialog).getByLabelText('Minimum amount'), '35000');
    await user.type(within(dialog).getByLabelText('Notice period, in days'), '30');
    await chooseOption(user, within(dialog).getByLabelText('Right to work where the job is'), 'Yes');
    await user.type(within(dialog).getByLabelText('Location'), 'Dubai');
    await chooseOption(user, within(dialog).getByLabelText('Can work from the job’s location'), 'Yes');
    await user.click(within(dialog).getByLabelText('Day'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenCalledWith({
      applicationId: APPLICATION,
      facts: {
        salary: { minMinor: 3_500_000, maxMinor: 3_500_000, currency: 'AED' },
        negotiable: null,
        noticeDays: 30,
        rightToWork: 'yes',
        location: 'Dubai',
        canWorkFromJobLocation: true,
        shifts: ['day'],
      },
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens filled from what is stored', async () => {
    show(data({ facts: STORED }));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit practical facts' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit practical facts' });
    expect((within(dialog).getByLabelText('Minimum amount') as HTMLInputElement).value).toBe('35000');
    expect((within(dialog).getByLabelText('Notice period, in days') as HTMLInputElement).value).toBe('30');
    expect((within(dialog).getByLabelText('Weekend') as HTMLInputElement).checked).toBe(true);
    expect(within(dialog).getByLabelText('Right to work where the job is').textContent).toBe('Yes');
  });

  it('Scenario: A single amount reads as one figure, with no "to" (AIV-P1-723)', () => {
    show(data({ facts: { ...STORED, salary: { minMinor: 3_500_000, maxMinor: 3_500_000, currency: 'AED' } } }));
    expect(panel().textContent).toContain('Salary expectationAED 35,000 a month · From the candidate');
  });

  it('Scenario: An older range stays until edited: saved untouched it is kept, a retyped amount is both its ends', async () => {
    const save = vi.fn(async () => ({ ok: true }) as const);
    show(data({ facts: STORED }), save);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit practical facts' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit practical facts' });
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    // SAFETY: mutation check: the hidden upper end dropped from the draft -> this failed (the range was lost).
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({ facts: expect.objectContaining({ salary: STORED.salary }) }),
    );
    await user.click(screen.getByRole('button', { name: 'Edit practical facts' }));
    const amount = within(screen.getByRole('dialog')).getByLabelText('Minimum amount');
    await user.clear(amount);
    await user.type(amount, '38000');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({
        facts: expect.objectContaining({ salary: { minMinor: 3_800_000, maxMinor: 3_800_000, currency: 'AED' } }),
      }),
    );
  });

  it('Scenario Outline: says why a value is refused, by field, and sends nothing', async () => {
    const save = vi.fn(async () => ({ ok: true }) as const);
    show(data(), save);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add practical facts' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Notice period, in days'), '200');
    await user.type(within(dialog).getByLabelText('Minimum amount'), '0');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('Enter a notice period from 0 to 180 days.')).toBeTruthy();
    expect(within(dialog).getByText('Give an amount more than 0, to at most two decimal places.')).toBeTruthy();
    expect(within(dialog).getByLabelText('Notice period, in days').getAttribute('aria-invalid')).toBe('true');
    expect(save).not.toHaveBeenCalled();
  });

  it('a refusal from the server names the field; a failed save keeps what was typed', async () => {
    const refused = vi.fn(async (): Promise<FactsResult> => ({
      ok: false,
      error: 'invalid',
      field: 'facts.location',
      message: 'applicationFacts.location.max',
    }));
    show(data(), refused);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add practical facts' }));
    await user.type(screen.getByLabelText('Location'), 'Dubai');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Keep the location to 80 characters.')).toBeTruthy();
    cleanup();

    show(
      data(),
      vi.fn(async (): Promise<FactsResult> => ({ ok: false, error: 'failed' })),
    );
    await user.click(screen.getByRole('button', { name: 'Add practical facts' }));
    await user.type(screen.getByLabelText('Location'), 'Dubai');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Could not save. Try again.');
    expect((screen.getByLabelText('Location') as HTMLInputElement).value).toBe('Dubai');
  });
});
