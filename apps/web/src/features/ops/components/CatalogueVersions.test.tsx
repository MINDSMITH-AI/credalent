// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { VersionRow } from '../domain/catalogueHistory.ts';
import { CATALOGUE_V1 } from '../../../test/catalogue-v1.ts';
import { catalogueView } from '../domain/catalogue.ts';
import { Catalogue } from './Catalogue.tsx';
import { CatalogueVersionDetail } from './CatalogueVersionDetail.tsx';
import { CatalogueVersions, Changes } from './CatalogueVersions.tsx';

// AIV-P1-371: change counts read as a sentence; a message argument the code does not supply fails the test.
vi.mock('next/link', () => ({
  default: ({ children, href }: React.ComponentProps<'a'>) => <a href={href}>{children}</a>,
}));
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const onError = (error: Error) => {
  throw error;
};
const withIntl = (ui: React.ReactElement) =>
  render(
    <IntlProvider {...intl} onError={onError}>
      {ui}
    </IntlProvider>,
  );
const row = (counts: VersionRow['counts']) =>
  ({
    version: 2,
    publishedAt: new Date('2026-11-18T08:00:00Z'),
    publishedBy: '0190d4a2-0000-7000-8000-00000000a001',
    publisherName: 'Pia Platform',
    reason: 'Add a skill',
    counts,
    evalStatus: null,
  }) as VersionRow;

describe('CatalogueVersions change counts', () => {
  // SAFETY: mutation check: restored `{deleted}` in the retired message -> the two cases with retired entries failed
  it.each([
    [{ added: 2, edited: 1, retired: 1 }, '2 added, 1 edited, 1 retired'],
    [{ added: 0, edited: 0, retired: 0 }, 'No changes'],
    [{ added: 3, edited: 0, retired: 0 }, '3 added'],
    [{ added: 0, edited: 2, retired: 1 }, '2 edited, 1 retired'],
    [null, 'First version'],
  ])('%j reads "%s"', (counts, text) => {
    withIntl(<Changes row={row(counts)} />);
    expect(screen.getByText(text)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/ops\.catalogue/);
  });

  it('shows the empty message and no key for an empty history', () => {
    withIntl(<CatalogueVersions rows={[]} page={1} pageCount={1} />);
    expect(screen.getByText('No versions yet')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/ops\.catalogue/);
  });

  it('takes only the count argument in each count message, which Changes supplies', () => {
    const { added, edited, retired } = (intl.messages as { ops: { catalogue: { history: Record<string, unknown> } } })
      .ops.catalogue.history;
    for (const message of [added, edited, retired])
      expect([...String(message).matchAll(/\{(\w+)/g)].map((m) => m[1])).toEqual(['count']);
  });
});

// AIV-P2-050 Scenarios: the list shows each version with its reason; a version's detail is read-only.
describe('the seeded first version', () => {
  const first = { ...row(null), version: 1, publishedBy: 'system:seed', publisherName: null, reason: 'Seeded' };

  it('its row reads System, the reason, "First version" and "No eval run", and opens the version', () => {
    withIntl(<CatalogueVersions rows={[first]} page={1} pageCount={1} />);
    const cells = document.querySelector('tbody tr')?.textContent;
    for (const word of ['Version 1', 'System', 'Seeded', 'First version', 'No eval run']) expect(cells).toContain(word);
    expect(screen.getByRole('link', { name: 'Version 1' }).getAttribute('href')).toBe('/ops/master-data/versions/1');
  });

  it('its detail holds no edit control', () => {
    withIntl(
      <CatalogueVersionDetail summary={first} changes={null}>
        <Catalogue view={catalogueView(CATALOGUE_V1)} />
      </CatalogueVersionDetail>,
    );
    expect(document.body.textContent).toContain('First version: master data as it was in code');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
