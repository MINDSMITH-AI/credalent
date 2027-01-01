// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { BrandingView } from '@/features/branding/domain/branding.ts';
import { ClientGlance } from './ClientGlance.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

// AIV-P1-389: "Pack preview dates stay together".
describe('Pack preview date', () => {
  it('the answer-by date is one nowrap run', () => {
    render(
      <IntlProvider {...intl}>
        <ClientGlance
          workspace="Falcon Pay"
          client={null}
          job="QA Engineer"
          answerBy="2026-12-10"
          members={[]}
          branding={{ accent: null, logoSrc: null } as unknown as BrandingView}
        />
      </IntlProvider>,
    );
    const date = screen.getByText('Thu 10 Dec');
    expect(date.className).toContain('whitespace-nowrap');
  });
});

// AIV-P1-328: one notation on the Send shortlist preview, never "82%".
describe('The score on the preview', () => {
  it('reads "82 of 100", with no percentage beside it', () => {
    render(
      <IntlProvider {...intl}>
        <ClientGlance
          workspace="Falcon Pay"
          client={null}
          job="QA Engineer"
          answerBy="2026-12-10"
          members={[
            {
              candidateId: 'p1',
              name: 'Priya Nair',
              match: 82,
              verified: null,
              atLevel: { met: 7, of: 11 },
              strengths: [],
              gap: null,
            },
          ]}
          branding={{ accent: null, logoSrc: null } as unknown as BrandingView}
        />
      </IntlProvider>,
    );
    const item = screen.getByText('Priya Nair').closest('li') as HTMLElement;
    expect(item.textContent).toContain('82 of 100');
    expect(item.textContent).not.toMatch(/\d%/);
  });
});

// AIV-P1-551: the glance is headed as the client's report is: the agency's own colour when one is stored.
// SAFETY: mutation check: BrandStrip drawn without `brand` -> this test failed (the accent band)
it('a stored brand colour heads the glance, with its readable text colour', () => {
  const { container } = render(
    <IntlProvider {...intl}>
      <ClientGlance
        workspace="Gulf Talent Partners"
        client="Falcon Pay"
        job="QA Engineer"
        answerBy="2026-12-10"
        members={[]}
        branding={{
          name: 'Gulf Talent Partners',
          accent: 'ink',
          logoSrc: null,
          brandColor: '#7A2A5E',
          onBrand: '#FFFFFF',
        }}
      />
    </IntlProvider>,
  );
  const scope = container.querySelector<HTMLElement>('[style*="--agency"]');
  expect(scope?.style.getPropertyValue('--agency')).toBe('#7A2A5E');
  expect(scope?.firstElementChild?.className).toContain('bg-agency');
  expect(screen.getByRole('img', { name: 'Gulf Talent Partners logo' }).className).toContain('bg-on-agency');
});

// AIV-P1-801, R31: "Tap Interview" stood beside a page whose button read "Move forward".
it('names the answers by the words on the client page’s own buttons', () => {
  render(
    <IntlProvider {...intl}>
      <ClientGlance
        workspace="Falcon Pay"
        client={null}
        job="QA Engineer"
        answerBy="2026-12-10"
        members={[]}
        branding={{ accent: null, logoSrc: null } as unknown as BrandingView}
      />
    </IntlProvider>,
  );
  const words = screen.getByText('Thu 10 Dec').parentElement?.textContent;
  for (const choice of Object.values(intl.messages.clientPack.simple.choices)) expect(words).toContain(choice);
});
