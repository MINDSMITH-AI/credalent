// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '@credalent/ui/testing';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { ReferenceLive } from './ReferenceLive.tsx';

const save = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/features/evidence-profile/services/reference.ts', () => ({ recordReference: save }));
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const data = {
  candidateId: '0190d4a2-0000-7000-8000-00000000c001',
  jobId: '0190d4a2-0000-7000-9000-000000001031',
  name: 'Sara Al Qahtani',
  today: '2026-12-04',
  options: [
    { source: 'CV', id: '0190d4a2-0000-7000-8000-00000000a001', excerpt: 'Cut inference cost by 40%' },
    { source: 'CV', id: '0190d4a2-0000-7000-8000-00000000a002', excerpt: 'Built a Gulf Arabic eval set' },
  ],
};
const draw = () =>
  render(
    <IntlProvider {...intl}>
      <ReferenceLive data={data} />
    </IntlProvider>,
  );

it('requires an explicit answer on each claim and saves the two exact IDs, then returns to the profile', async () => {
  const user = userEvent.setup();
  draw();
  const submit = screen.getByRole('button', { name: 'Save reference' });
  await user.click(submit);
  expect(await screen.findByText('Choose how the referee worked with the candidate.')).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByLabelText('How the referee was chosen'));
  expect(save).not.toHaveBeenCalled();
  await chooseOption(user, screen.getByLabelText('How the referee was chosen'), 'nominated');
  await chooseOption(user, screen.getByLabelText('Relationship to the candidate'), 'manager');
  await chooseOption(user, screen.getByLabelText('Seniority relative to the candidate'), 'more_senior');
  fireEvent.change(screen.getByLabelText('Worked together from'), { target: { value: '2023-03' } });
  fireEvent.change(screen.getByLabelText('Worked together to'), { target: { value: '2025-06' } });
  await chooseOption(user, screen.getByRole('combobox', { name: 'Claim 1' }), data.options[0]?.id ?? '');
  await chooseOption(user, screen.getByLabelText('What did the referee confirm?'), 'confirmed');
  await user.type(screen.getByLabelText('Referee’s words'), 'Saw the cost report.');
  await user.click(screen.getByRole('button', { name: 'Add a claim' }));
  await chooseOption(user, screen.getByRole('combobox', { name: 'Claim 2' }), data.options[1]?.id ?? '');
  await user.click(submit);
  expect(await screen.findByText('Choose the referee’s answer.')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  await chooseOption(
    user,
    screen.getAllByLabelText('What did the referee confirm?')[1] as HTMLElement,
    'could_not_say',
  );
  await user.type(screen.getAllByLabelText('Referee’s words')[1] as HTMLElement, 'Did not see it.');
  save.mockResolvedValueOnce('reference_claim').mockResolvedValueOnce(null);
  await user.click(submit);
  expect(await screen.findByText('Choose a claim from this candidate’s evidence.')).toBeTruthy();
  expect(router.replace).not.toHaveBeenCalled();
  await user.click(submit);
  await waitFor(() =>
    expect(router.replace).toHaveBeenCalledWith(
      '/app/candidates/' + data.candidateId + '?job=' + data.jobId + '#references',
    ),
  );
  expect(save).toHaveBeenLastCalledWith({
    candidateId: data.candidateId,
    jobId: data.jobId,
    calledOn: data.today,
    calledRole: 'manager',
    relativeLevel: 'more_senior',
    origin: 'nominated',
    overlapFrom: '2023-03',
    overlapTo: '2025-06',
    claims: [
      { itemId: data.options[0]?.id, answer: 'confirmed', notes: 'Saw the cost report.' },
      { itemId: data.options[1]?.id, answer: 'could_not_say', notes: 'Did not see it.' },
    ],
  });
});

it('uses the shared leave dialog to protect unsaved notes', async () => {
  draw();
  await userEvent.type(screen.getByLabelText('Referee’s words'), 'Saw the report.');
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('dialog')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});

it('leaves an untouched form without asking', async () => {
  const user = userEvent.setup();
  draw();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(router.push).toHaveBeenCalled();
});

it('leads back to the candidate by name', () => {
  draw();
  const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
  expect(crumbs.textContent).toBe('Candidates/Sara Al Qahtani/Record a reference');
  expect(screen.getByRole('link', { name: 'Sara Al Qahtani' }).getAttribute('href')).toBe(
    `/app/candidates/${data.candidateId}?job=${data.jobId}`,
  );
});
