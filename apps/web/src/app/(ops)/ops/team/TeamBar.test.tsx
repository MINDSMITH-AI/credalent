// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import TeamPage from './page.tsx';

// AIV-P1-765: "Add people" is in the People tab's bottom bar.
vi.mock('@/server/operator', () => ({
  platformOperator: async () => ({}),
  teamList: async () => ({ rows: [], now: new Date('2026-12-28T06:00:00Z'), emails: true }),
}));
vi.mock('./TeamHeader.tsx', () => ({ TeamHeader: () => null }));
vi.mock('@/features/ops/components/OperatorTeam.tsx', () => ({ TeamTabs: () => null }));
vi.mock('./OperatorTeamClient.tsx', () => ({ OperatorTeamClient: () => null }));
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const bar = () => document.querySelector<HTMLElement>('[data-page-bar]');
describe('Team, People tab', () => {
  it('has "Add people" in the bottom bar', async () => {
    show(await TeamPage());
    expect(screen.getAllByRole('link', { name: 'Add people' })).toHaveLength(1);
    const link = within(bar() as HTMLElement).getByRole('link', { name: 'Add people' });
    expect(link.getAttribute('href')).toBe('/ops/team/new');
  });

  it('no longer has it in the header', async () => {
    const { TeamHeader } = await vi.importActual<typeof import('./TeamHeader.tsx')>('./TeamHeader.tsx');
    show(await TeamHeader({ current: 'people' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Team' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Add people' })).toBeNull();
  });
});
