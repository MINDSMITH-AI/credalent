// @vitest-environment jsdom
import { evalSummary } from '@credalent/ai/eval-summary';
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, expect, it } from 'vitest';
import { QualityReport } from '@/features/ops/components/QualityReport.tsx';
import { evalView } from '@/features/ops/domain/evalResults.ts';
import { qualityView, rankingView } from '@/features/ops/domain/quality.ts';
import { EvalClient } from './EvalClient.tsx';

// AIV-P2-245: the page's two long tables each page, so their pagers are two landmarks with two names.
afterEach(cleanup);

const MONTHS = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
const workspaces = Array.from({ length: 11 }, (_, i) => ({
  id: `w${i}`,
  name: `QA Falcon ${i}`,
  counts: { feedback: [], outcomes: [] },
}));

// SAFETY: mutation check: gave both pagers the shared "Pages" label -> this test failed
it('names the workspaces pager apart from the eval one', async () => {
  const task = {
    task: '',
    promptVersion: 'a@1',
    deployment: 'gpt-main' as const,
    cases: 1,
    pairCases: 0,
    passed: true,
    gates: [],
  };
  const recorded = {
    at: '2026-12-24T08:00:00.000Z',
    repeats: 1,
    tasks: Array.from({ length: 11 }, (_, i) => ({ ...task, task: `evidence.task${i}` })),
    coverage: { filled: 0, gap: 0, notApplicable: 0 },
  };
  const { container } = render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <QualityReport
        view={qualityView(workspaces)}
        ranking={rankingView([], MONTHS, { agreementMin: 70, overridesMax: 25, disputesMax: 2 })}
        model={{ prompt: 'evidence.mapToCompetency@8', releasedOn: '2026-11-04' }}
        alertLines={null}
      />
      <EvalClient view={evalView({ ...evalSummary(), recorded })} />
    </IntlProvider>,
  );
  const names = screen.getAllByRole('navigation').map((nav) => nav.getAttribute('aria-label'));
  expect(names).toEqual(['Pages of workspaces', 'Pages of AI eval results']);
  const found = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  expect(found.violations.map((violation) => violation.id)).toEqual([]);
});
