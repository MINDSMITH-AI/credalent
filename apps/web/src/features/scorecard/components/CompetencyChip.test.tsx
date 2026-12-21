// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { EvidenceCard } from '@/features/evidence-profile/domain/evidenceCards.ts';
import { CompetencyChip, CompetencyEvidence } from './CompetencyEvidence.tsx';

// AIV-P1-514: what the round tests, always an icon and a word (status colour never alone). Synthetic data only.
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);

const card = (over: Partial<EvidenceCard>): EvidenceCard => ({
  competencyId: 'c1',
  name: 'Retrieval and evaluation',
  weightPercent: 20,
  lead: null,
  items: [{ id: 'e1', excerpt: 'Built an evaluation set', highlighted: false, own: null }],
  sources: [],
  claimOnly: false,
  limits: [],
  claims: false,
  ...over,
});
const show = (evidence: EvidenceCard | null) =>
  render(
    <IntlProvider {...intl}>
      <CompetencyChip competency={{ evidence }} />
    </IntlProvider>,
  );

describe('CompetencyChip', () => {
  it('reads "Claim to test" with its icon when the competency rests on claims only', () => {
    show(card({ claimOnly: true }));
    expect(screen.getByText('Claim to test').querySelector('svg')).toBeTruthy();
  });

  it('reads "Unassessed" with its icon with no evidence at all', () => {
    show(null);
    expect(screen.getByText('Unassessed').querySelector('svg')).toBeTruthy();
    cleanup();
    show(card({ items: [] }));
    expect(screen.getByText('Unassessed')).toBeTruthy();
  });

  it('draws nothing when evidence backs the competency', () => {
    const { container } = show(card({}));
    expect(container.textContent).toBe('');
  });
});

const draw = (source?: string) =>
  render(
    <IntlProvider {...intl}>
      <CompetencyEvidence
        competency={
          {
            evidence: card({
              items: [
                {
                  id: 'e1',
                  excerpt: 'Built an evaluation set',
                  highlighted: true,
                  own: null,
                  ...(source && { source }),
                },
              ],
            }),
          } as Parameters<typeof CompetencyEvidence>[0]['competency']
        }
      />
    </IntlProvider>,
  );

describe('CompetencyEvidence: no source, no highlight', () => {
  // SAFETY: mutation check: `source={item.source ?? ''}` replaced by a placeholder string -> this test failed (an unsourced fact was marked)
  it('a fact with no source reads plain: no highlight, no source line', () => {
    const { container } = draw();
    expect(container.querySelector('mark')).toBeNull();
    expect(screen.getByText('Built an evaluation set')).toBeTruthy();
  });

  it('a sourced fact is highlighted with its source named once', () => {
    const { container } = draw('CV, page 1');
    expect(container.querySelector('mark')).toBeTruthy();
    expect(screen.getAllByText('CV, page 1')).toHaveLength(1);
  });
});
