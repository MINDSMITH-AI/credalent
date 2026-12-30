// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { chooseOption } from '@credalent/ui/testing';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ReferenceFormData } from './domain/references.ts';
import { useReferenceController } from './hooks/useReferenceController.ts';
import { ReferenceForm } from './components/ReferenceForm.tsx';

// AIV-P1-775 (F2). Synthetic ids only.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('./services/reference.ts', () => ({ recordReference: vi.fn() }));
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const data: ReferenceFormData = {
  candidateId: '0190d4a2-0000-7000-8000-000000000775',
  jobId: '0190d4a2-0000-7000-8000-000000000776',
  today: '2026-12-30',
  name: 'Ayesha Perera',
  options: [
    { id: '0190d4a2-0000-7000-8000-000000000777', excerpt: 'Ran the migration', source: 'CV' },
    { id: '0190d4a2-0000-7000-8000-000000000778', excerpt: 'Led the on-call rota', source: 'CV' },
  ],
};
function Page() {
  return <ReferenceForm data={data} view={useReferenceController(data)} />;
}

const show = () =>
  render(
    <IntlProvider {...intl}>
      <Page />
    </IntlProvider>,
  );
const input = (name: string) => document.querySelector(`[name="${name}"]`) as HTMLInputElement;
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }));
const select = async (label: string, value: string, at = 0) =>
  chooseOption(userEvent, screen.getAllByRole('combobox', { name: label })[at] as HTMLElement, value);
/** Every field filled but the two months, so the checks across fields run. */
const fill = async () => {
  await select('How the referee was chosen', 'nominated');
  await select('Relationship to the candidate', 'manager');
  await select('Seniority relative to the candidate', 'same_level');
  await select('Claim 1', data.options[0]?.id ?? '');
  await select('What did the referee confirm?', 'confirmed');
  fireEvent.change(input('claims.0.notes'), { target: { value: 'Synthetic note.' } });
};

describe('Scenario Outline: An error goes when the field is fixed (the reference form)', () => {
  // SAFETY: mutation check: mode back to 'onBlur' -> this test failed (the error stayed)
  it('drops the error as a valid value is typed, before the field is left', async () => {
    show();
    const called = document.querySelector('input[name="calledOn"]') as HTMLInputElement;
    fireEvent.change(called, { target: { value: '' } });
    fireEvent.focusOut(called);
    const message = 'Enter a valid date on or before today.';
    expect(await screen.findByText(message)).toBeTruthy();
    fireEvent.input(called, { target: { value: '2026-12-01' } });
    await vi.waitFor(() => expect(screen.queryByText(message)).toBeNull());
  });

  // SAFETY: mutation check: `onOverlapToChange` not given to the "to" month -> this test failed (the error stayed)
  it('drops the order error on "from" when "to" is corrected', async () => {
    show();
    await fill();
    fireEvent.change(input('overlapFrom'), { target: { value: '2025-06' } });
    fireEvent.change(input('overlapTo'), { target: { value: '2025-01' } });
    await save();
    const message = intl.messages.references.errors.overlap_order;
    expect(await screen.findByText(message)).toBeTruthy();
    fireEvent.input(input('overlapTo'), { target: { value: '2025-09' } });
    await vi.waitFor(() => expect(screen.queryByText(message)).toBeNull());
  });

  // SAFETY: mutation check: `deps: 'overlapFrom'` on the "to" month instead -> this test failed ("from" marked early)
  it('leaves an untouched "from" alone while "to" is filled', async () => {
    show();
    await fill();
    fireEvent.input(input('overlapTo'), { target: { value: '2025-06' } });
    fireEvent.focusOut(input('overlapTo'));
    fireEvent.input(input('overlapTo'), { target: { value: '2025-07' } });
    await new Promise((done) => setTimeout(done, 50));
    expect(screen.queryByText(intl.messages.references.errors.month)).toBeNull();
  });

  // SAFETY: mutation check: `onClaimChosen` not given to the claim's register -> this test failed (the error stayed)
  it('drops the duplicate claim message when one of the two is changed', async () => {
    show();
    await fill();
    fireEvent.change(input('overlapFrom'), { target: { value: '2025-01' } });
    fireEvent.change(input('overlapTo'), { target: { value: '2025-06' } });
    await userEvent.click(screen.getByRole('button', { name: 'Add a claim' }));
    await select('Claim 2', data.options[0]?.id ?? '');
    await select('What did the referee confirm?', 'confirmed', 1);
    fireEvent.change(input('claims.1.notes'), { target: { value: 'Synthetic note.' } });
    await save();
    const message = intl.messages.references.errors.duplicate;
    expect(await screen.findByText(message)).toBeTruthy();
    await select('Claim 2', data.options[1]?.id ?? '');
    await vi.waitFor(() => expect(screen.queryByText(message)).toBeNull());
  });
});
