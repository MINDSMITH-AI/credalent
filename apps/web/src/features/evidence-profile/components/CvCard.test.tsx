// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CvDownload } from '../domain/cvDownloads.ts';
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
  ...over,
});
const show = (cvs: CvDownload[]) =>
  render(
    <IntlProvider {...intl}>
      <CvCard cvs={cvs} />
    </IntlProvider>,
  );

describe('CvCard (AIV-P1-707)', () => {
  it('Scenario: a read CV has a same-tab Download CV link to the opaque file route and its status', async () => {
    const { container } = show([cv()]);
    const link = screen.getByRole('link', { name: /Download CV/ });
    expect(link.getAttribute('href')).toBe(`/api/files/${FILE}/link`);
    expect(link.getAttribute('target')).toBeNull();
    expect(screen.getByText('Read')).toBeTruthy();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('Scenario: each stored CV gets its own action', () => {
    show([cv(), cv({ sourceId: 's2', fileId: 'f2', addedAt: '2026-12-05T08:00:00Z' })]);
    expect(screen.getAllByRole('link', { name: /Download CV/ })).toHaveLength(2);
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
    show([cv({ read })]);
    expect(screen.getByText(words)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Download CV/ })).toBeTruthy();
  });
});
