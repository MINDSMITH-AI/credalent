// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { healthView, type HealthReads } from '../domain/health.ts';
import { HealthReport } from './HealthReport.tsx';

// AIV-P5-023: System health in its states. Synthetic workspaces (personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const draw = (reads: HealthReads) =>
  render(
    <IntlProvider {...intl}>
      <HealthReport view={healthView(reads)} />
    </IntlProvider>,
  );

const empty: HealthReads = { appReady: true, credalentEmails: [], workspaces: [] };
const busy: HealthReads = {
  ...empty,
  workspaces: [
    {
      id: 'w1',
      name: 'Example Retail Group',
      paused: false,
      emails: [
        { template: 'evidence-request', status: 'sent', count: 939, stuck: 0 },
        { template: 'evidence-request', status: 'bounced', count: 61, stuck: 0 },
      ],
      cvs: { waiting: 12, deferred: 3, done: 20, failed: 0, recent: 180 },
      checks: { waiting: 48, done: 0, failed: 0, recent: 0, reads: { done: 0, failed: 0 } },
      remindersToday: 312,
    },
  ],
};

const lineOf = (label: string) => screen.getByText(label).closest('li')?.textContent;

describe('HealthReport', () => {
  it('reads each service in words with an icon, the delivery rows and the waiting work, with no axe violation', async () => {
    const { container } = draw(busy);
    const chip = screen.getByText('Degraded: one sender').closest('span');
    expect(chip?.querySelector('svg')).not.toBeNull();
    expect(lineOf('Payments')).toContain('Not yet available');
    const table = screen.getByRole('table', { name: 'Email delivery by template and sender, last 7 days' });
    const row = (name: string) => within(table).getByText(name).closest('tr')?.textContent;
    expect(row('Evidence request')).toContain('93.9%');
    expect(row('All emails from Example Retail Group')).toContain('6.1%');
    expect(screen.getByText('More than 3% of Example Retail Group’s emails bounced.')).toBeTruthy();
    expect(lineOf('CVs waiting to be read')).toContain('12 · about 1 minute');
    expect(lineOf('Evidence checks waiting')).toContain('48 · time not yet available');
    expect(lineOf('CVs waiting for tomorrow’s AI budget')).toBe('CVs waiting for tomorrow’s AI budget3');
    expect(screen.getByText('“Delivered” means sent with no failure or bounce reported since.')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Email delivery' }).contains(table)).toBe(true);
    expect(lineOf('Evidence request reminders still due today')).toContain('312');
    const found = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(found.violations).toEqual([]);
  });

  it('says how many emails are stuck and in which template (AIV-P2-242)', () => {
    draw({ ...empty, credalentEmails: [{ template: 'invoice', status: 'queued', count: 2, stuck: 2 }] });
    expect(screen.getByText('Degraded: 2 emails not going out')).toBeTruthy();
    expect(screen.getByText('Invoice: 2 emails not confirmed as sent 30 minutes after they were due.')).toBeTruthy();
  });

  it('with nothing to count: never "Operational" for work or email, and 0 waiting', () => {
    draw(empty);
    for (const service of ['CV reading and import', 'Evidence checks', 'Email sending', 'Payments'])
      expect(lineOf(service)).toContain('Not yet available');
    expect(screen.getByText('No email sent in the last 7 days.')).toBeTruthy();
    expect(lineOf('CVs waiting to be read')).toBe('CVs waiting to be read0');
  });
});
