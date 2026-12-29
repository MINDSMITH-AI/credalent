// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { CountriesPage, CountryChange, ListedCountry } from '@/features/ops/domain/countries.ts';
import { CountriesClient } from './CountriesClient.tsx';

// AIV-P5-074: Countries and VAT with its controller, state by state (the A-Countries* artboards). Synthetic operators.
const call = vi.fn();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/features/ops/services/countries.ts', () => ({
  addCountry: (input: unknown) => call('add', input),
  addRate: (input: unknown) => call('rate', input),
  retireCountry: (input: unknown) => call('retire', input),
}));

const uae: ListedCountry = {
  countryKey: 'ae',
  label: 'United Arab Emirates',
  treatment: 'standard',
  rateBp: 500,
  currency: 'AED',
  effectiveFrom: '2018-01-01',
  version: 1,
  status: 'active',
  changeable: true,
};
const singaporeRow: ListedCountry = {
  ...uae,
  countryKey: 'sg',
  label: 'Singapore',
  treatment: 'reverse_charge',
  rateBp: null,
  version: 2,
};
const launch: CountryChange = {
  version: 1,
  at: new Date('2026-10-01T06:00:00Z'),
  who: null,
  kind: 'added',
  country: 'United Arab Emirates',
  reason: 'Launch scope',
};
const page = (over: Partial<CountriesPage> = {}): CountriesPage => ({
  rows: [uae],
  history: [launch],
  version: 1,
  names: { ae: 'United Arab Emirates', sg: 'Singapore' },
  today: '2026-11-20',
  operator: 'Pia Platform',
  ...over,
});

let intl: Awaited<ReturnType<typeof intlConfig>>;
const ui = (over?: Partial<CountriesPage>) => (
  <IntlProvider {...intl}>
    <CountriesClient {...page(over)} />
  </IntlProvider>
);
const user = userEvent.setup();
const button = (name: string) => screen.getByRole('button', { name });
const table = (name: string) => within(screen.getByRole('table', { name }));
const heading = (name: string) => screen.getByRole('heading', { level: 1, name });
const clean = async () => {
  const { violations } = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(violations.map((v) => v.id)).toEqual([]);
};
const singapore = async () => {
  await user.click(button('Add a country'));
  await user.type(screen.getByLabelText('Country code'), 'sg');
  await user.click(screen.getByRole('radio', { name: 'Reverse charge' }));
  await user.type(screen.getByLabelText('Effective from'), '2027-02-01');
  await user.type(screen.getByLabelText('Reason'), 'First customer in Singapore');
};

beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  vi.clearAllMocks();
  call.mockResolvedValue({ ok: true });
});
afterEach(cleanup);

it('lists each country with its treatment and status, and who changed what and why', async () => {
  render(
    ui({
      rows: [
        uae,
        { ...uae, rateBp: 750, effectiveFrom: '2027-02-01', version: 2, status: 'scheduled', changeable: false },
        { ...singaporeRow, version: 4 },
        { ...uae, countryKey: 'qa', label: 'Qatar', version: 6, status: 'retired', changeable: false },
      ],
      history: [
        { ...launch, version: 2, who: 'Pia Platform', kind: 'rate', at: new Date('2026-11-19T06:41:00Z') },
        launch,
      ],
    }),
  );
  const countries = table('Countries');
  expect(countries.getByRole('row', { name: /AE Standard, 5% AED 1 January 2018 Active 1/ })).toBeTruthy();
  expect(countries.getByRole('row', { name: /Standard, 7.5% AED 1 February 2027 Scheduled 2/ })).toBeTruthy();
  expect(countries.getByRole('row', { name: /^Qatar ?QA .* Retired 6/ })).toBeTruthy();
  // Only a country's own line can be changed: not a start still to come, not a retired country. The UAE never retires.
  expect(countries.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
    'New rate for United Arab Emirates',
    'New rate for Singapore',
    'Retire Singapore',
  ]);
  const history = table('History');
  expect(
    history.getByRole('row', {
      name: /19 November 2026, 10:41 Gulf time Pia Platform New rate United Arab Emirates 2/,
    }),
  ).toBeTruthy();
  expect(history.getByRole('row', { name: /System Added United Arab Emirates 1 Launch scope/ })).toBeTruthy();
  await clean();
});

const master = () =>
  within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Master data' });
// AIV-P1-770: Master data opens this page.
it('starts its breadcrumb at Master data, on the list and on a step', async () => {
  render(ui());
  expect(master().getAttribute('href')).toBe('/ops/master-data');
  await user.click(button('Add a country'));
  expect(master().getAttribute('href')).toBe('/ops/master-data');
});

it('with no country, says so and offers the first', async () => {
  render(ui({ rows: [], history: [] }));
  expect(screen.getByRole('heading', { name: 'No countries yet' })).toBeTruthy();
  await user.click(button('Add a country'));
  expect(document.activeElement).toBe(within(heading('Add a country')).getByText('Add a country'));
});

it('pages a long history ten at a time', async () => {
  const history = Array.from({ length: 12 }, (_, i) => ({ ...launch, version: 12 - i }));
  render(ui({ history }));
  expect(screen.getByText('1–10 of 12')).toBeTruthy();
  await user.click(button('Next page'));
  expect(screen.getByText('11–12 of 12')).toBeTruthy();
  expect(table('History').getAllByRole('row')).toHaveLength(3);
});

it('names every field to correct and saves nothing', async () => {
  render(ui());
  await user.click(button('Add a country'));
  await user.click(button('Preview'));
  expect(screen.getByRole('alert').textContent).toContain('4 fields to correct');
  for (const words of [
    'Use a 2-letter country code, like SG.',
    'Write a rate, like 5.',
    'Choose a date.',
    'Write a reason of at least 10 characters.',
  ])
    expect(screen.getByText(words)).toBeTruthy();
  await user.type(screen.getByLabelText('Country code'), 'ae');
  await user.click(button('Preview'));
  expect(screen.getByText('This country is already in the list.')).toBeTruthy();
  expect(call).not.toHaveBeenCalled();
  await clean();
});

it('adds a country only after its preview, and says from when it applies', async () => {
  render(ui());
  await singapore();
  // Its name shows as soon as the code is known, and reverse charge asks for no rate.
  expect(screen.getByText('Singapore')).toBeTruthy();
  expect(screen.queryByLabelText('Rate, %')).toBeNull();
  await user.click(button('Preview'));
  for (const words of [
    'Singapore (SG)',
    'Not in the list',
    'Scheduled',
    'Invoices dated from 1 February 2027 for customers in Singapore use it.',
    'Reverse charge wording goes here. The tax adviser has not answered yet.',
    'Reverse charge invoices to Singapore stay drafts until their wording is ready.',
  ])
    expect(screen.getByText(words)).toBeTruthy();
  expect(call).not.toHaveBeenCalled();
  await clean();

  await user.click(button('Save'));
  expect(call).toHaveBeenCalledExactlyOnceWith('add', {
    expectedVersion: 1,
    countryKey: 'sg',
    treatment: 'reverse_charge',
    rateBp: null,
    effectiveFrom: '2027-02-01',
    reason: 'First customer in Singapore',
  });
  expect(await screen.findByText(/^Saved\. Singapore, version 2, starts on 1 February 2027\./)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'See it in the audit log' }).getAttribute('href')).toBe('/ops/audit');
});

it('a new rate says what it keeps, and Back keeps what was typed', async () => {
  render(ui());
  await user.click(button('New rate for United Arab Emirates'));
  heading('New rate for United Arab Emirates');
  expect(screen.getByText('Standard, 5%, version 1')).toBeTruthy();
  // Everyone with no billing details is billed in the UAE, so it always has a rate.
  expect(screen.queryByRole('radio', { name: 'Reverse charge' })).toBeNull();
  await user.type(screen.getByLabelText('Rate, %'), '7.5');
  await user.type(screen.getByLabelText('Effective from'), '2027-01-01');
  await user.type(screen.getByLabelText('Reason'), 'Synthetic rate change');
  await user.click(button('Preview'));
  expect(screen.getByText('Invoices dated before 1 January 2027 keep Standard, 5%.')).toBeTruthy();
  await user.click(button('Back'));
  expect(screen.getByLabelText<HTMLInputElement>('Rate, %').value).toBe('7.5');
  await user.click(button('Preview'));
  await user.click(button('Save'));
  expect(call).toHaveBeenCalledWith('rate', expect.objectContaining({ countryKey: 'ae', rateBp: 750 }));
});

it('retires a country with a reason only', async () => {
  render(ui({ rows: [uae, singaporeRow], version: 2 }));
  await user.click(button('Retire Singapore'));
  expect(screen.queryByLabelText('Effective from')).toBeNull();
  await user.type(screen.getByLabelText('Reason'), 'No customers there any more');
  await user.click(button('Preview'));
  expect(screen.getByText('No new subscription or invoice can use Singapore.')).toBeTruthy();
  expect(screen.getByText('Retired, from today')).toBeTruthy();
  await user.click(button('Save'));
  expect(call).toHaveBeenCalledWith('retire', {
    expectedVersion: 2,
    countryKey: 'sg',
    reason: 'No customers there any more',
  });
  expect(await screen.findByText(/Singapore is retired\. Nothing was deleted\./)).toBeTruthy();
});

it('says that a rate still to come is dropped too, for this country only', async () => {
  const later = { effectiveFrom: '2027-02-01', status: 'scheduled' as const, changeable: false };
  const rows = [uae, { ...uae, ...later, rateBp: 750 }, singaporeRow, { ...singaporeRow, ...later, version: 3 }];
  render(ui({ rows, version: 3 }));
  await user.click(button('Retire Singapore'));
  await user.type(screen.getByLabelText('Reason'), 'No customers there any more');
  await user.click(button('Preview'));
  expect(screen.getAllByText(/is dropped too/).map((line) => line.textContent)).toEqual([
    'Reverse charge from 1 February 2027 is dropped too: it never starts.',
  ]);
});

it('when someone else saved first, says who, and keeps what was typed for the latest list', async () => {
  call.mockResolvedValue({
    ok: false,
    error: 'stale',
    by: { name: 'Theo Platform', version: 2, at: new Date('2026-11-20T06:41:00Z') },
  });
  const { rerender } = render(ui());
  await singapore();
  await user.click(button('Preview'));
  await user.click(button('Save'));
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Theo Platform saved version 2 on 20 November 2026, 10:41 Gulf time. Your change was not saved.',
  );
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  await user.click(button('Load the latest'));
  expect(refresh).toHaveBeenCalledOnce();
  rerender(ui({ version: 2 }));
  expect(screen.getByLabelText<HTMLInputElement>('Country code').value).toBe('SG');
  call.mockResolvedValue({ ok: true });
  await user.click(button('Preview'));
  await user.click(button('Save'));
  expect(call).toHaveBeenLastCalledWith('add', expect.objectContaining({ expectedVersion: 2 }));
});

it('a refusal goes back to its field; a failure stays on the preview and says nothing changed', async () => {
  render(ui());
  await singapore();
  await user.click(button('Preview'));
  call.mockRejectedValueOnce(new Error('network'));
  await user.click(button('Save'));
  expect((await screen.findByRole('alert')).textContent).toContain('Nothing was changed');
  call.mockResolvedValueOnce({ ok: false, error: 'date_in_past' });
  await user.click(button('Save'));
  expect(await screen.findByText('This date is in the past. Choose today or later.')).toBeTruthy();
});
