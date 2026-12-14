// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { CopyLink } from '../domain/copyLink.ts';
import { ApplicationLinks } from './ApplicationLinks.tsx';

const links = {
  listing: 'https://credalent.example/jobs/senior-ai-engineer-x7k2',
  direct: 'https://credalent.example/jobs/senior-ai-engineer-x7k2/apply',
  linkedin: 'https://credalent.example/jobs/senior-ai-engineer-x7k2/apply?source=linkedin',
};
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (copyLink: CopyLink) =>
  render(
    <IntlProvider {...intl}>
      <ApplicationLinks links={links} copyLink={copyLink} />
    </IntlProvider>,
  );

it('Scenario: Copy LinkedIn link hands the tagged URL to the copy action', async () => {
  const copy = vi.fn(async () => undefined);
  show({ state: null, copy });
  await userEvent.setup().click(screen.getByRole('button', { name: 'Copy LinkedIn link' }));
  expect(copy).toHaveBeenCalledWith('linkedin', links.linkedin);
  await userEvent.setup().click(screen.getByRole('button', { name: 'Copy direct link' }));
  expect(copy).toHaveBeenCalledWith('direct', links.direct);
});

it('reports the result in an <output> (a live status region), for success and for a refused clipboard', () => {
  show({ state: { which: 'linkedin', ok: true }, copy: async () => undefined });
  expect(screen.getByText('LinkedIn link copied.').tagName).toBe('OUTPUT');
  cleanup();
  show({ state: { which: 'direct', ok: false }, copy: async () => undefined });
  expect(screen.getByText(/not copied/).tagName).toBe('OUTPUT');
});
