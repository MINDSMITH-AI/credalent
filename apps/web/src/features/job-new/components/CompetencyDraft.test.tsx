// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DraftResult } from '../domain/draft.ts';
import { CompetencyDraft } from './CompetencyDraft.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const drafted = (over: Partial<Extract<DraftResult, { status: 'drafted' }>>): DraftResult => ({
  status: 'drafted',
  competencies: [],
  leftOutNonSkill: false,
  leftOutLine: null,
  guardNotes: [],
  jobType: 'product_management',
  industry: null,
  ...over,
});

const show = (result: DraftResult, over: Partial<ComponentProps<typeof CompetencyDraft>> = {}) =>
  render(
    <IntlProvider {...intl}>
      <CompetencyDraft
        result={result}
        rows={[]}
        editingId={null}
        removedId={null}
        drafting={false}
        title="Product Owner"
        evidence={null}
        errors={{}}
        industry={null}
        packs={[]}
        more={[]}
        refusedId={null}
        onIndustry={vi.fn()}
        industriesOpen={false}
        onToggleIndustries={vi.fn()}
        earlierJobs={[]}
        onDuplicate={vi.fn()}
        copying={null}
        onConfirmCopy={vi.fn()}
        onCancelCopy={vi.fn()}
        total={0}
        totalRefused={false}
        balancing={null}
        onBalance={vi.fn()}
        onConfirmBalance={vi.fn()}
        onCancelBalance={vi.fn()}
        industryKept={null}
        redraftNotice={null}
        onUndoIndustry={vi.fn()}
        onAddFromPack={vi.fn()}
        emptyRubric={false}
        onAdd={vi.fn()}
        onUseStarters={vi.fn()}
        onEdit={vi.fn()}
        onDone={vi.fn()}
        onChange={vi.fn()}
        onRemove={vi.fn()}
        onRestore={vi.fn()}
        {...over}
      />
    </IntlProvider>,
  );

describe('Feature: The fairness guard says what it changed (AIV-P1-484)', () => {
  it('names a renamed item and each line left out with its reason, without the generic text', () => {
    show(
      drafted({
        leftOutNonSkill: true,
        guardNotes: [
          { kind: 'renamed', from: 'GCC payments experience', to: 'GCC payments' },
          { kind: 'left_out', line: 'Must have worked at a big tech company.', reason: 'pedigree' },
          { kind: 'left_out', line: '5+ years experience.', reason: 'years' },
        ],
      }),
    );
    expect(
      screen.getByText(
        'Renamed “GCC payments experience” to “GCC payments”, so it is judged on work shown, not time spent.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Left out: “Must have worked at a big tech company.” It asks for a kind of employer or school, not a competency.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Left out: “5+ years experience.” It asks for years, not work.')).toBeTruthy();
    expect(screen.queryByText(/such as a nationality or an age/)).toBeNull();
  });

  it('keeps the generic text only when the model refused with no line and the guard named none', () => {
    show(drafted({ leftOutNonSkill: true }));
    expect(screen.getByText(/such as a nationality or an age/)).toBeTruthy();
  });

  // SAFETY: mutation check: the guardNotes.some(left_out) test replaced by guardNotes.length === 0 -> this test failed
  it('keeps the generic text when the model refused with no line and the guard only renamed an item', () => {
    show(
      drafted({
        leftOutNonSkill: true,
        guardNotes: [{ kind: 'renamed', from: 'GCC payments experience', to: 'GCC payments' }],
      }),
    );
    expect(screen.getByText(/such as a nationality or an age/)).toBeTruthy();
    expect(screen.getByText(/Renamed “GCC payments experience” to “GCC payments”/)).toBeTruthy();
  });

  it('names a place or time reason', () => {
    show(
      drafted({
        leftOutNonSkill: true,
        guardNotes: [
          { kind: 'left_out', line: 'UAE experience is required.', reason: 'place' },
          { kind: 'left_out', line: 'Relevant experience.', reason: 'time' },
        ],
      }),
    );
    expect(screen.getByText('Left out: “UAE experience is required.” It names a place, not work.')).toBeTruthy();
    expect(screen.getByText('Left out: “Relevant experience.” It asks for time spent, not work.')).toBeTruthy();
  });

  it("still names the model's own refusal line", () => {
    show(drafted({ leftOutNonSkill: true, leftOutLine: 'Must be under 40 and a UAE national.' }));
    expect(
      screen.getByText(
        'Left out: “Must be under 40 and a UAE national.” It asks for something other than a competency. Candidates are judged on evidence of their work.',
      ),
    ).toBeTruthy();
  });
});

describe('Feature: A redraft says what changed (AIV-P1-485)', () => {
  it('shows the counts and the names added, removed and renamed', () => {
    show(drafted({}), {
      redraftNotice: { was: 10, now: 9, added: ['Roadmap'], removed: ['SLOs'], renamed: [{ from: 'A', to: 'B' }] },
    });
    expect(screen.getByText('This draft has 9 competencies (was 10).')).toBeTruthy();
    expect(screen.getByText('Added: Roadmap.')).toBeTruthy();
    expect(screen.getByText('Removed: SLOs.')).toBeTruthy();
    expect(screen.getByText('Renamed “A” to “B”.')).toBeTruthy();
  });
});
