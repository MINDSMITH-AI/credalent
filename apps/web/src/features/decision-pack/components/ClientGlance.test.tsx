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
