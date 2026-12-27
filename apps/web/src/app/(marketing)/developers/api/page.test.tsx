// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REFUSAL_STATUS } from '@/features/channels/domain/inboundApi.ts';
import ApiDocsPage from './page';

// AIV-P2-172, "Scenario: The documentation page".
vi.mock('@/server/seo', () => ({ siteOrigin: () => 'https://app.credalent.example' }));
vi.mock('../../../ThemeControl.tsx', () => ({ ThemeControl: () => null }));

afterEach(cleanup);

describe('the API page', () => {
  it('shows the request, every status the route answers and the 10 MB limit, with no real key; passes axe', async () => {
    render(await ApiDocsPage());
    const text = document.body.textContent ?? '';
    expect(text).toContain('curl -X POST https://app.credalent.example/api/v1/jobs/JOB_ID/applications');
    expect(text).toContain('Authorization: Bearer $CREDALENT_API_KEY');
    const answers = screen.getAllByRole('listitem').map((li) => li.textContent);
    for (const status of [202, 401, 403, 405, ...Object.values(REFUSAL_STATUS), 500])
      expect(
        answers.some((a) => a?.startsWith(String(status))),
        String(status),
      ).toBe(true);
    expect(text).toContain('PDF, Word (.docx), JPG or PNG file of up to 10 MB');
    expect((await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });
});
