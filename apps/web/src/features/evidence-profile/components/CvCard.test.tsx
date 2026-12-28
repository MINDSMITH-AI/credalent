// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CvDownload } from '../domain/cvDownloads.ts';
import type { RereadState, RereadView } from '../domain/reread.ts';
import { CvCard } from './CvCard.tsx';

// AIV-P1-707: one "Download CV" per stored CV, offered only for a clean file. Synthetic cast only.
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const FILE = '0190d4a2-0000-7000-8000-0000000000f1';
const cv = (over: Partial<CvDownload> = {}): CvDownload => ({
  sourceId: 's1',
  fileId: FILE,
  read: 'read',
  file: 'ready',
  addedAt: '2026-12-01T08:00:00Z',
  jobTitle: 'QA Automation Engineer',
  ...over,
});
const reread = (sourceId: string, over: Partial<RereadState> = {}): RereadState => ({
  target: { candidateId: 'c1', jobId: 'j1', sourceId },
  running: false,
  askedAt: '2026-12-01T08:00:00Z',
  links: null,
  ...over,
});
const view = (): RereadView => ({
  pending: false,
  planFor: () => undefined,
  outcomeFor: () => null,
  onOpen: vi.fn(),
  onClose: vi.fn(),
  onConfirm: vi.fn(async () => undefined),
});
const show = (cvs: CvDownload[], again = view()) =>
  render(
    <IntlProvider {...intl}>
      <CvCard cvs={cvs} name="Fatima Al Hammadi" reread={again} />
    </IntlProvider>,
  );

describe('CvCard (AIV-P1-707)', () => {
  it('Scenario: a read CV has a same-tab Download CV link to the opaque file route and its status', async () => {
    const { container } = show([cv({ reread: reread('s1') })]);
    const link = screen.getByRole('link', { name: /Download CV/ });
    expect(link.getAttribute('href')).toBe(`/api/files/${FILE}/link`);
    expect(link.getAttribute('target')).toBeNull();
    expect(screen.getByText('Read')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Re-read CV and links/ })).toBeTruthy();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('Scenario: each stored CV gets its own actions, with the job and the date it came in', async () => {
    const again = view();
    show(
      [
        cv({ reread: reread('s1') }),
        cv({ sourceId: 's2', addedAt: '2026-12-05T08:00:00Z', jobTitle: null, reread: reread('s2') }),
      ],
      again,
    );
    expect(screen.getAllByRole('link', { name: /Download CV/ })).toHaveLength(2);
    expect(screen.getByText('Came in 1 Dec 2026 for QA Automation Engineer')).toBeTruthy();
    expect(screen.getByText('Came in 5 Dec 2026')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Re-read CV and links that came in 5 Dec 2026' }));
    expect(again.onOpen).toHaveBeenCalledExactlyOnceWith(reread('s2').target);
    expect(again.onConfirm).not.toHaveBeenCalled();
  });

  it('offers no re-read the server did not put on the CV, and none twice while it runs', () => {
    show([cv(), cv({ sourceId: 's2', read: 'reading', reread: reread('s2', { running: true }) })]);
    const buttons = screen.getAllByRole('button', { name: /Re-read/ });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.hasAttribute('disabled')).toBe(true);
  });

  it.each([
    ['waiting', 'CV not available to download yet'],
    ['unavailable', 'CV not available to download'],
  ] as const)('a file that is %s has no action and says %s', (file, words) => {
    show([cv({ file })]);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText(words)).toBeTruthy();
  });

  it.each([
    ['unreadable', 'Could not be read'],
    ['notRead', 'Not read yet'],
    ['reading', 'Being read'],
  ] as const)('a %s CV shows "%s" and can still be downloaded', (read, words) => {
    show([cv({ read, reread: reread('s1') })]);
    expect(screen.getByText(words)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Download CV/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Re-read/ })).toBeTruthy();
  });
});
