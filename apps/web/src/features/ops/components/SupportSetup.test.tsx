// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  emailsTable,
  errorsTable,
  guidesTable,
  integrationsTable,
  invitationsTable,
  jobsTable,
  membersTable,
  settingsTable,
  type SetupTable,
} from '../domain/setup.ts';
import { SupportSetup } from './SupportSetup.tsx';

// AIV-P5-083: the read-only setup view, from what the server's reads return. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const at = new Date('2026-11-22T05:20:00Z');
const people = new Map([['u1', { name: 'Omar Agency', email: 'omar@example.com' }]]);
const job = {
  id: 'j1',
  title: 'QA Lead',
  description: 'Synthetic job description.',
  stage: 'collecting_evidence' as const,
  clientId: null,
  hiringOwnerUserId: 'u1',
  published: true,
};
const show = (table: SetupTable, page = 1) =>
  render(
    <IntlProvider {...intl}>
      <SupportSetup workspace={{ id: 'w', name: 'Gulf Talent Partners' }} until={at} table={table} page={page} />
    </IntlProvider>,
  );
const cells = () =>
  within(screen.getByRole('table'))
    .getAllByRole('cell')
    .map((cell) => cell.textContent);

describe('the setup view', () => {
  it('says until when and that it is logged, links each part, and opens a job’s description by keyboard', async () => {
    const user = userEvent.setup();
    const { container } = show(jobsTable([job], people, []));
    expect(container.textContent).toContain('22 November 2026 09:20 Gulf time. Every section you open is logged.');
    const nav = screen.getByRole('navigation', { name: 'Parts of the setup' });
    expect(within(nav).getAllByRole('link')).toHaveLength(8);
    expect(within(nav).getByRole('link', { name: 'Jobs' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Emails' }).getAttribute('href')).toBe(
      '/ops/workspaces/w/setup?section=emails',
    );
    expect(cells()).toEqual(expect.arrayContaining(['QA Lead', 'Collecting evidence', 'Omar Agency', 'Yes']));
    expect(screen.queryByText('Synthetic job description.')).toBeNull();
    screen.getByRole('button', { expanded: false }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByText('Synthetic job description.')).toBeTruthy();
    expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
  });

  it('shows 10 rows a page, with the pager linking the next', () => {
    const table = emailsTable(
      Array.from({ length: 11 }, (_, i) => ({
        messageId: `m${i}`,
        template: 'candidate-email' as const,
        status: 'bounced' as const,
        at,
        sentAt: null,
      })),
    );
    show(table);
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(11);
    expect(screen.getByRole('link', { name: /Next/ }).getAttribute('href')).toBe(
      '/ops/workspaces/w/setup?section=emails&page=2',
    );
    cleanup();
    show(table, 2);
    expect(cells()).toContain('m10');
    expect(cells()).not.toContain('m0');
  });

  it('leaves out a column empty, or "No", on every row, and says so once above the table', () => {
    show(jobsTable([{ ...job, hiringOwnerUserId: null, published: false }], people, []));
    const headers = within(screen.getByRole('table'))
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    expect(headers).toEqual(['Job title', 'Stage', 'Details']);
    for (const line of [
      'Client: none on every row.',
      'Hiring owner: none on every row.',
      'Published: no on every row.',
    ])
      expect(screen.getByText(line)).toBeTruthy();
  });

  it('says the email list is the newest 200, and names a candidate email no further', () => {
    show(emailsTable([{ messageId: 'm1', template: 'candidate-email', status: 'sent', at, sentAt: null }]));
    expect(screen.getByText(/^Up to the newest 200 emails\./)).toBeTruthy();
    expect(screen.getByText('Sent: none on every row.')).toBeTruthy();
    expect(cells()).toContain('Candidate email');
  });

  it.each<[string, SetupTable, string[]]>([
    [
      'settings and rounds',
      settingsTable(
        {
          name: 'Gulf Talent Partners',
          type: 'agency',
          timeZone: 'Asia/Dubai',
          workWeek: 'mon_fri',
          hasLogo: false,
          hiringFocus: 'several',
          accent: 'teal',
        } as Parameters<typeof settingsTable>[0],
        [{ number: 1, name: null, format: 'video_call' }],
        (key) => `Job type ${key}`,
      ),
      ['Kind', 'Agency', 'Monday to Friday', 'Several of these', 'Deep teal', 'No', 'Round 1', 'Video call'],
    ],
    [
      'members',
      membersTable(
        [{ userId: 'u1', role: 'admin', status: 'active', jobIds: ['j1'], clientIds: [] }],
        people,
        [job],
        [],
      ),
      ['Omar Agency', 'omar@example.com', 'Admin', 'Active', '1'],
    ],
    [
      'invitations',
      invitationsTable([{ email: 'rana@example.com', name: null, role: 'recruiter', expiresAt: at }]),
      ['rana@example.com', 'Recruiter', '22 November 2026 09:20 Gulf time'],
    ],
    [
      'scoring guides',
      guidesTable([{ jobId: 'j1', version: 7, status: 'approved', approvedBy: 'u1', approvedAt: at }], people, [job]),
      ['QA Lead', '7', 'Approved', 'Omar Agency'],
    ],
    [
      'integrations',
      integrationsTable(
        { connectorEnabled: true, teamsTranscripts: false },
        [{ userId: 'u1', organisation: 'Gulf Talent Partners', connectedAt: at }],
        [{ name: 'Job board', createdAt: at, lastUsedAt: null }],
        people,
      ),
      ['ChatGPT and Claude', 'Omar Agency, Gulf Talent Partners', 'API key', 'Job board'],
    ],
    [
      'the error reference',
      errorsTable({ errorReference: 'a1b2-c3d4', page: '/app/jobs/[jobId]', jobId: 'j1' }, [job]),
      ['a1b2-c3d4', '/app/jobs/[jobId]', 'QA Lead'],
    ],
  ])('draws %s', (_what, table, expected) => {
    show(table);
    expect(cells()).toEqual(expect.arrayContaining(expected));
  });

  it('says so when there is nothing to show', () => {
    show(errorsTable(null, []));
    expect(screen.getByText('Nothing here.')).toBeTruthy();
  });
});
