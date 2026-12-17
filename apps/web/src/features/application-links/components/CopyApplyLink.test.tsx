// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { CopyLink } from '../domain/copyLink.ts';
import { CopyApplyLink } from './CopyApplyLink.tsx';

// AIV-P1-551: the job header's copy-link control. Synthetic addresses only.
const links = {
  listing: 'https://credalent.example/jobs/senior-ai-engineer-x7k2',
  direct: 'https://credalent.example/jobs/senior-ai-engineer-x7k2/apply',
  linkedin: 'https://credalent.example/jobs/senior-ai-engineer-x7k2/apply?source=linkedin',
};
const copy = vi.fn(async () => undefined);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(() => {
  cleanup();
  copy.mockClear();
});
const show = (value: typeof links | null, state: CopyLink['state'] = null) =>
  render(
    <IntlProvider {...intl}>
      <CopyApplyLink links={value} copyLink={{ state, copy }} publishHref="/app/jobs/j1/rubric" />
    </IntlProvider>,
  );

it('Scenario: a published job copies its apply page address, and the LinkedIn-tagged one', async () => {
  show(links, { which: 'direct', ok: true });
  await userEvent.click(screen.getByRole('button', { name: 'Copy apply link' }));
  expect(copy).toHaveBeenLastCalledWith('direct', links.direct);
  expect(screen.getByText('Direct link copied.')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Copy LinkedIn link' }));
  expect(copy).toHaveBeenLastCalledWith('linkedin', links.linkedin);
});

it('Scenario: a job that is not published points to where it is published', async () => {
  show(null);
  await userEvent.tab();
  expect((await screen.findByRole('tooltip')).textContent).toContain('Publish to get an apply link');
  expect(copy).not.toHaveBeenCalled();
  expect(screen.getByRole('link', { name: 'Publish to get an apply link' }).getAttribute('href')).toBe(
    '/app/jobs/j1/rubric',
  );
  expect(screen.queryByRole('button', { name: 'Copy apply link' })).toBeNull();
});
