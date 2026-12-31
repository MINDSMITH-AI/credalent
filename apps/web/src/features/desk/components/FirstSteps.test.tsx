// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FirstSteps } from './FirstSteps.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const show = (canInvite: boolean) =>
  render(
    <IntlProvider {...intl}>
      <FirstSteps canInvite={canInvite} demo={null} switchTo={async () => {}} />
    </IntlProvider>,
  );

describe('Scenario: An empty account shows the first steps (F60)', () => {
  it('offers to add a job, approve its guide, add CVs and invite a colleague, in that order', () => {
    show(true);
    expect(screen.getAllByRole('listitem').map((li) => li.querySelector('b')?.textContent)).toEqual([
      'Add a job',
      'Approve its scoring guide',
      'Add CVs',
      'Invite a colleague',
    ]);
    expect(screen.getByRole('link', { name: 'Add a job' }).getAttribute('href')).toBe('/app/jobs/new');
    expect(screen.getByRole('link', { name: 'Invite' }).getAttribute('href')).toBe('/app/settings/members');
    expect(screen.getByText('No open jobs yet.')).toBeTruthy();
  });

  it('offers no invite link to who may not invite, and says who can', () => {
    show(false);
    expect(screen.queryByRole('link', { name: 'Invite' })).toBeNull();
    expect(screen.getByText('An admin of this workspace can invite them.')).toBeTruthy();
  });
});
