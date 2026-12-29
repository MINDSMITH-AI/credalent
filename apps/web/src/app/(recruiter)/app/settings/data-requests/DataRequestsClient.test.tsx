// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CorrectionRow } from '@/features/settings/domain/corrections.ts';
import { DataRequestsClient } from './DataRequestsClient.tsx';

// AIV-P5-061: a workspace admin reads a correction request and marks it done. Synthetic only.

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const { markCorrectionDone } = vi.hoisted(() => ({ markCorrectionDone: vi.fn() }));
vi.mock('@/features/settings/services/corrections.ts', () => ({ markCorrectionDone }));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);

const request: CorrectionRow = {
  requestId: '0190d4a2-0000-7000-8000-000000000301',
  records: [{ candidateId: '0190d4a2-0000-7000-8000-000000000302', name: 'Arjun Menon' }],
  description: 'My notice period is 30 days, not 90',
  requestedAt: new Date('2026-11-05T09:00:00Z'),
  dueAt: new Date('2026-12-05T09:00:00Z'),
  overdue: true,
};
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

describe('Feature: A workspace corrects the record (AIV-P5-061)', () => {
  it('Scenario: The admin reads the description and marks it done with a note, required', async () => {
    markCorrectionDone.mockResolvedValue('done');
    const { container } = render(
      <IntlProvider {...intl}>
        <DataRequestsClient requests={[request]} />
      </IntlProvider>,
    );
    expect(screen.getByText(request.description)).toBeTruthy();
    expect(screen.getByText('Overdue').querySelector('svg')).toBeTruthy();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    await press('Mark done: Arjun Menon');
    const dialog = screen.getByRole('dialog');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Mark done' }).disabled).toBe(true);
    await userEvent.type(screen.getByRole('textbox', { name: 'What did you do?' }), 'Updated the notice period');
    expect((await axe.run(dialog, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    expect(markCorrectionDone).not.toHaveBeenCalled();
    await press('Mark done');
    expect(markCorrectionDone.mock.calls).toEqual([
      [{ requestId: request.requestId, note: 'Updated the notice period' }],
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a candidate with two records here has a link to each', () => {
    const two = [...request.records, { candidateId: '0190d4a2-0000-7000-8000-000000000303', name: 'Arjun Menon' }];
    render(
      <IntlProvider {...intl}>
        <DataRequestsClient requests={[{ ...request, records: two }]} />
      </IntlProvider>,
    );
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(
      two.map((r) => `/app/candidates/${r.candidateId}`),
    );
    expect(screen.getByRole('link', { name: 'Open record 2 of 2, Arjun Menon' })).toBeTruthy();
  });
});
