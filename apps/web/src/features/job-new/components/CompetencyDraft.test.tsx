// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DraftResult, DraftRow } from '../domain/draft.ts';
import { CompetencyDraft } from './CompetencyDraft.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const row = (id: string, weightPercent: number): DraftRow => ({
  id,
  name: `Competency ${id}`,
  evidenceExpected: 'Evidence',
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
  why: null,
  excerpts: [],
  pack: null,
  removed: false,
});

const show = (result: DraftResult, rows: DraftRow[]) => {
  const fn = vi.fn();
  const props: ComponentProps<typeof CompetencyDraft> = {
    result,
    rows,
    editingId: null,
    removedId: null,
    drafting: false,
    title: 'Senior Product Designer',
    evidence: null,
    errors: {},
    industry: null,
    packs: [],
    more: [],
    refusedId: null,
    onIndustry: fn,
    industriesOpen: false,
    onToggleIndustries: fn,
    earlierJobs: [],
    onDuplicate: fn,
    onAddFromPack: fn,
    emptyRubric: false,
    onAdd: fn,
    onUseStarters: fn,
    onEdit: fn,
    onDone: fn,
    onChange: fn,
    onRemove: fn,
    onRestore: fn,
  };
  return render(
    <IntlProvider {...intl}>
      <CompetencyDraft {...props} />
    </IntlProvider>,
  );
};

const drafted: DraftResult = {
  status: 'drafted',
  competencies: [],
  leftOutNonSkill: false,
  leftOutLine: null,
  jobType: 'ai_llm_engineering',
  industry: null,
};

describe('AIV-P1-507 Scenario: Drafted competencies are a proposal the recruiter approves', () => {
  it('shows "Draft · 100%" and the assistant note after Credalent drafts, and the weights total', () => {
    show(drafted, [row('a', 60), row('b', 40)]);
    expect(screen.getByRole('heading', { name: 'Competencies and weights' })).toBeTruthy();
    expect(screen.getByText('Draft · 100%')).toBeTruthy();
    expect(screen.getByText(/Review the weights with the hiring owner before you approve\./)).toBeTruthy();
  });

  // SAFETY: mutation check: drew the note for any kept row -> the copied-rubric case failed (the assistant did not draft it)
  it('a copied rubric is a draft too, but the assistant note is only for what Credalent drafted', () => {
    show({ status: 'copied', from: 'Earlier job' }, [row('a', 100)]);
    expect(screen.getByText('Draft · 100%')).toBeTruthy();
    expect(screen.queryByText(/Review the weights with the hiring owner/)).toBeNull();
  });

  it('shows neither before there is a competency', () => {
    show({ status: 'idle' }, []);
    expect(screen.queryByText(/^Draft ·/)).toBeNull();
  });
});
