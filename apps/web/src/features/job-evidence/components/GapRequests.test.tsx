// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { GapRequestsView } from '../domain/gaps.ts';
import { GapRequests } from './GapRequests.tsx';

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const view = (over: Partial<GapRequestsView> = {}): GapRequestsView => ({
  open: false,
  preview: null,
  unticked: new Set(),
  count: 0,
  later: new Set(),
  skipped: [],
  onOpen: vi.fn(),
  onToggle: vi.fn(),
  onConfirm: vi.fn(async () => {}),
  onCancel: vi.fn(),
  ...over,
});
const show = (reach: 'ask' | 'met' | 'unassessed', over: Partial<GapRequestsView> = {}) =>
  render(
    <IntlProvider {...intl}>
      <GapRequests view={view(over)} reach={reach} />
    </IntlProvider>,
  );

// AIV-P2-119 "Nobody to ask": the reason is true for whoever has been assessed.
it.each([
  ['met', 'Every assessed candidate meets the mandatory competencies and skills.'],
  ['unassessed', 'No candidate is assessed yet.'],
] as const)('is disabled and says why when %s', (reach, why) => {
  show(reach);
  expect(screen.getByRole('button', { name: 'Draft requests for the gaps that matter most' })).toHaveProperty(
    'disabled',
    true,
  );
  screen.getByText(why);
});

it('names who the last confirm did not draft for', () => {
  show('ask', { skipped: [{ name: 'Omar Al Suwaidi', reason: 'open_request' }] });
  screen.getByText('Not drafted: Omar Al Suwaidi already has an open request for this job.');
});
