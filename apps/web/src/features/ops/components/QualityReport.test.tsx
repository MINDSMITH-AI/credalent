// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import axe from 'axe-core';
import { qualityView, rankingView, type WorkspaceRanking } from '../domain/quality.ts';
import { QualityReport } from './QualityReport.tsx';

// AIV-P1-127: the Scoring quality page in its states. Synthetic workspaces (personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const MONTHS = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
const LINES = { agreementMin: 70, overridesMax: 25, disputesMax: 2 };
const draw = (view: ReturnType<typeof qualityView>, ranking: WorkspaceRanking[] = []) =>
  render(
    <IntlProvider {...intl}>
      <QualityReport
        view={view}
        ranking={rankingView(ranking, MONTHS, LINES)}
        model={{ prompt: 'evidence.mapToCompetency@8', releasedOn: '2026-11-04' }}
        alertLines={null}
      />
    </IntlProvider>,
  );

describe('QualityReport', () => {
  it('Scenario: Nothing to count yet: each tile reads "Not yet available", never 0%', () => {
    draw(qualityView([]));
    // Three AI quality tiles, and agreement, overridden and authorship disputes; the chart reads it for all six months.
    expect(screen.getAllByText('Not yet available').length).toBeGreaterThanOrEqual(6);
    expect(screen.queryByText(/%/)).toBeNull();
    expect(screen.getByText('No AI output has been rated yet.')).toBeTruthy();
  });

  it('a version row reads its rates, marked Observed, and the reason codes behind "Corrected"', () => {
    draw(
      qualityView([
        {
          id: 'w1',
          name: 'Gulf Talent Partners',
          counts: {
            feedback: [
              {
                templateVersion: 'assessment.suggestQuestions@1',
                deployment: 'gpt-main',
                verdict: 'helpful',
                reasonCode: null,
                count: 36,
              },
              {
                templateVersion: 'assessment.suggestQuestions@1',
                deployment: 'gpt-main',
                verdict: 'not_helpful',
                reasonCode: 'unclear',
                count: 9,
              },
              {
                templateVersion: 'assessment.suggestQuestions@1',
                deployment: 'gpt-main',
                verdict: 'corrected',
                reasonCode: 'wrong_competency',
                count: 5,
              },
            ],
            outcomes: [],
          },
        },
        { id: 'w2', name: 'Sample Logistics LLC', counts: { feedback: [], outcomes: [] } },
      ]),
    );
    const versions = within(screen.getByRole('table', { name: 'AI feedback by prompt version and deployment' }));
    const row = versions.getByRole('row', { name: /assessment\.suggestQuestions@1/ });
    expect(row.textContent).toContain('72%');
    expect(row.textContent).toContain('18%');
    expect(row.textContent).toContain('10%');
    expect(row.textContent).toContain('Wrong competency: 5');
    // Observed once per column, in the header (AIV-P1-390, D-26), not in each cell.
    expect(within(row).queryByText('Observed')).toBeNull();
    expect(versions.getAllByText('Observed')).toHaveLength(3);

    // A small workspace says it once, in its signals line; the other figures are withheld, not repeated.
    fireEvent.click(screen.getByRole('button', { name: 'Show AI quality signals of Sample Logistics LLC' }));
    const details = screen.getByText('Signals').closest('dl') as HTMLElement;
    expect(details.textContent?.match(/Too few to show/g)).toHaveLength(1);
  });

  it('the opened row shows the full workspace name, which the row itself may truncate', () => {
    const name = 'Gulf Talent Partners Recruitment and Advisory Services LLC';
    draw(qualityView([{ id: 'w1', name, counts: { feedback: [], outcomes: [] } }]));
    fireEvent.click(screen.getByRole('button', { name: `Show AI quality signals of ${name}` }));
    const details = screen.getByText('Signals').closest('dl') as HTMLElement;
    expect(within(details).getByText(name)).toBeTruthy();
  });

  const sample = { id: 'w2', name: 'Sample Logistics LLC', counts: { feedback: [], outcomes: [] } };
  const ranked: WorkspaceRanking = {
    id: 'w2',
    agreement: [
      { month: '2026-10', views: 100, agreed: 67 },
      { month: '2026-11', views: 50, agreed: 29 },
    ],
    overrides: [{ month: '2026-11', decisions: 50, overridden: 19 }],
  };

  it('Scenario: A workspace below the alert line: 58%, 38%, Down 9 and the status with an icon and the words', () => {
    draw(qualityView([sample]), [ranked]);
    const row = within(screen.getByRole('table', { name: 'Scoring quality by workspace' })).getByRole('row', {
      name: /Sample Logistics LLC/,
    });
    for (const text of ['58%', '38%', 'Down 9', 'Below the alert line']) expect(row.textContent).toContain(text);
    expect(within(row).getByText('Below the alert line').closest('span')?.querySelector('svg')).toBeTruthy();
  });

  it('Scenario: A source not built: "Authorship disputes" reads "Not yet available", in its tile and its column', () => {
    draw(qualityView([sample]), [ranked]);
    const tile = screen.getByText('Authorship disputes').closest('div')?.parentElement as HTMLElement;
    expect(tile.textContent).toContain('Not yet available');
    const row = within(screen.getByRole('table', { name: 'Scoring quality by workspace' })).getByRole('row', {
      name: /Sample Logistics LLC/,
    });
    expect(within(row).getAllByText('Not yet available')).toHaveLength(1);
  });

  it('the scoring model tile names the evidence mapping prompt and the day the change log released it', () => {
    draw(qualityView([]));
    expect(screen.getByText('Version 8')).toBeTruthy();
    expect(screen.getByText('evidence.mapToCompetency@8 · released 4 Nov')).toBeTruthy();
  });

  it('the chart has a text alternative naming every month, and the page has no axe violation', async () => {
    const { container } = draw(qualityView([sample]), [ranked]);
    expect(
      screen.getByRole('group', {
        name: 'Calibration agreement by month: June Not yet available, July Not yet available, August Not yet available, September Not yet available, October 67%, November 58%.',
      }),
    ).toBeTruthy();
    const found = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(found.violations).toEqual([]);
  });
});

const signalRows = () => screen.getAllByRole('button', { name: /^Show AI quality signals of/ });

describe('"By workspace"', () => {
  it('shows 10 a page with the pager', () => {
    draw(
      qualityView(
        Array.from({ length: 12 }, (_, n) => ({
          id: `w${n}`,
          name: `Sample Workspace ${String(n).padStart(2, '0')}`,
          counts: { feedback: [], outcomes: [] },
        })),
      ),
    );
    expect(signalRows()).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(signalRows()).toHaveLength(2);
  });
});
