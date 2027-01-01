// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption, listedOptions } from '@credalent/ui/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RubricEditorView, SkillsView, SkillUpgradeView } from '../domain/rubric.ts';
import { CompetencySkills, SkillsEditor, SkillsSummary } from './RubricSkills.tsx';

// AIV-P1-560: the skills of the rubric page, at the component layer. Synthetic skills only.

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const ui = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

const row = (more: Partial<SkillsView['rows'][number]> = {}): SkillsView['rows'][number] => ({
  skillKey: 'reranking',
  source: 'platform',
  competencies: ['Retrieval design'],
  levelNeeded: 4,
  type: 'mandatory',
  weightPercent: null,
  name: 'Retrieval and reranking',
  aliases: [],
  category: 'technical',
  levelText: 'Designs it alone',
  pinned: false,
  ...more,
});

describe('Scenario: Add a required skill', () => {
  it('shows under its competency with the level word, mandatory and the weight, and not under another', () => {
    ui(
      <>
        <CompetencySkills
          skills={[row({ weightPercent: 50 }), row({ skillKey: 'x_one', name: 'Elsewhere', competencies: ['Cost'] })]}
          competency={{ name: 'retrieval  DESIGN', levelNeeded: 4, type: 'mandatory' }}
        />
      </>,
    );
    const list = screen.getByRole('list');
    expect(within(list).getByText('Retrieval and reranking')).toBeTruthy();
    expect(within(list).getByText('Advanced (4 of 5)')).toBeTruthy();
    expect(within(list).getByText('Mandatory')).toBeTruthy();
    expect(within(list).getByText('Skill weight 50%')).toBeTruthy();
    expect(screen.queryByText('Elsewhere')).toBeNull();
  });

  it('marks a skill private to the workspace', () => {
    ui(
      <CompetencySkills
        skills={[row({ source: 'workspace' })]}
        competency={{ name: 'Retrieval design', levelNeeded: 4, type: 'mandatory' }}
      />,
    );
    expect(screen.getByText('Private to this workspace')).toBeTruthy();
  });
});

// AIV-P1-781 (F75).
describe('Scenario: One need has one level', () => {
  it('points out a skill that asks less than the competency naming it, and nothing once they agree', () => {
    const competency = { name: 'Strong Python programming skills', levelNeeded: 4, type: 'mandatory' as const };
    const python = { name: 'Python', competencies: [competency.name] };
    ui(<CompetencySkills skills={[row({ ...python, levelNeeded: 3, type: 'desirable' })]} competency={competency} />);
    expect(
      screen.getByText(
        /“Strong Python programming skills” asks for Advanced \(4 of 5\) · Mandatory, and the skill Python for Proficient \(3 of 5\) · Desirable\./,
      ),
    ).toBeTruthy();
    cleanup();
    ui(<CompetencySkills skills={[row(python)]} competency={competency} />);
    expect(screen.queryByText(/One need, two levels/)).toBeNull();
  });
});

describe('Scenario: Existing rubric without skills', () => {
  it('says "Skill score: Not assessed, no skill requirements set"', () => {
    ui(<SkillsSummary skills={{ rows: [], catalogueVersion: null, libraryRevision: null }} upgrade={null} />);
    expect(screen.getByText('Skill score: Not assessed, no skill requirements set')).toBeTruthy();
  });

  it('with skills it never invents a score, and says what the approval pinned', () => {
    ui(
      <SkillsSummary
        skills={{ rows: [row({ pinned: true })], catalogueVersion: 4, libraryRevision: 2 }}
        upgrade={null}
      />,
    );
    expect(
      screen.getByText('Skill score: shown on each profile and in Compare. It never changes the ranking.'),
    ).toBeTruthy();
    expect(screen.getByText('Pinned to catalogue version 4 and library revision 2 when approved')).toBeTruthy();
  });
});

const upgrade = (more: Partial<SkillUpgradeView> = {}): SkillUpgradeView => ({
  preview: {
    fromVersion: 4,
    toVersion: 5,
    changes: [{ kind: 'renamed', key: 'vector_search', from: 'Vector search', to: 'Vector retrieval' }],
  },
  open: true,
  reason: '',
  pending: false,
  status: 'idle',
  onOpenChange: vi.fn(),
  onReason: vi.fn(),
  onConfirm: vi.fn(async () => undefined),
  ...more,
});

describe('Scenario: Master data changes do not move an approved rubric', () => {
  const rows = { rows: [row({ pinned: true })], catalogueVersion: 4, libraryRevision: null };

  it('lists "Renamed: Vector search -> Vector retrieval" and confirms only with a reason', async () => {
    const view = upgrade();
    const { rerender } = ui(<SkillsSummary skills={rows} upgrade={view} />);
    expect(screen.getByText('Renamed: Vector search -> Vector retrieval')).toBeTruthy();
    const confirm = screen.getByRole('button', { name: 'Confirm upgrade' });
    expect(confirm).toHaveProperty('disabled', true);
    await userEvent.click(confirm);
    expect(view.onConfirm).not.toHaveBeenCalled();
    const withReason = upgrade({ reason: 'New catalogue' });
    rerender(
      <IntlProvider {...intl}>
        <SkillsSummary skills={rows} upgrade={withReason} />
      </IntlProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Confirm upgrade' }));
    expect(withReason.onConfirm).toHaveBeenCalledOnce();
  });

  it('opens from "Upgrade to version 5" and changes nothing until confirmed', async () => {
    const view = upgrade({ open: false });
    ui(<SkillsSummary skills={rows} upgrade={view} />);
    await userEvent.click(screen.getByRole('button', { name: 'Upgrade to version 5' }));
    expect(view.onOpenChange).toHaveBeenCalledWith(true);
    expect(view.onConfirm).not.toHaveBeenCalled();
  });
});

const editor = (more: Partial<RubricEditorView> = {}): RubricEditorView => ({
  editing: true,
  competencies: [
    {
      name: 'Retrieval design',
      evidenceExpected: '',
      weightPercent: 60,
      levelNeeded: 3,
      type: 'mandatory',
      origin: 'from_description',
    },
    {
      name: 'Cost and reliability',
      evidenceExpected: '',
      weightPercent: 40,
      levelNeeded: 3,
      type: 'mandatory',
      origin: 'from_description',
    },
  ],
  skills: [row(), row({ skillKey: 'vector_search', name: 'Vector search', competencies: ['Cost and reliability'] })],
  skillIssue: null,
  skillOptions: [{ key: 'chunking', source: 'workspace', name: 'Chunking' }],
  successStatement: '',
  total: 100,
  canSave: true,
  pending: false,
  dirty: false,
  status: 'idle',
  onStart: vi.fn(),
  onCancel: vi.fn(),
  onChange: vi.fn(),
  onAdd: vi.fn(),
  onRemove: vi.fn(),
  onSkillChange: vi.fn(),
  onSkillAdd: vi.fn(),
  onSkillRemove: vi.fn(),
  onSuccessStatement: vi.fn(),
  onSave: vi.fn(),
  ...more,
});

describe('The skill editor', () => {
  it('changes a level, a weight and the competencies a skill sits under, and removes it by name', async () => {
    const e = editor();
    ui(<SkillsEditor editor={e} />);
    const first = screen.getByRole('group', { name: 'Retrieval and reranking' });
    await chooseOption(userEvent, within(first).getByLabelText('Level the job needs'), '5');
    expect(e.onSkillChange).toHaveBeenCalledWith(0, { levelNeeded: 5 });
    await userEvent.type(within(first).getByLabelText('Skill weight (optional)'), '5');
    expect(e.onSkillChange).toHaveBeenCalledWith(0, { weightPercent: 5 });
    await userEvent.click(within(first).getByRole('checkbox', { name: 'Cost and reliability' }));
    expect(e.onSkillChange).toHaveBeenCalledWith(0, { competencies: ['Retrieval design', 'Cost and reliability'] });
    await userEvent.click(screen.getByRole('button', { name: 'Remove Retrieval and reranking' }));
    expect(e.onSkillRemove).toHaveBeenCalledWith(0);
  });

  it('adds from the library, marking a private skill', async () => {
    const e = editor();
    ui(<SkillsEditor editor={e} />);
    expect(await listedOptions(userEvent, screen.getByLabelText('Add a skill'))).toContain(
      'Chunking (private to this workspace)',
    );
    await chooseOption(userEvent, screen.getByLabelText('Add a skill'), 'workspace:chunking');
    expect(e.onSkillAdd).toHaveBeenCalledWith({ key: 'chunking', source: 'workspace', name: 'Chunking' });
  });

  it('Scenario: Skill weights are separate: shows "Skill weights must total 100" and the total, never a competency weight', () => {
    ui(
      <SkillsEditor
        editor={editor({
          skills: [
            row({ weightPercent: 60 }),
            row({ skillKey: 'a_b_c', name: 'B', weightPercent: 30 }),
            row({ skillKey: 'c_d_e', name: 'C', weightPercent: 20 }),
          ],
          skillIssue: 'weights',
        })}
      />,
    );
    expect(screen.getByText('Skill weights total 110')).toBeTruthy();
    expect(screen.getByText('Skill weights must total 100')).toBeTruthy();
  });

  it('with no skills says the skill score is not assessed', () => {
    ui(<SkillsEditor editor={editor({ skills: [] })} />);
    expect(screen.getByText('Skill score: Not assessed, no skill requirements set')).toBeTruthy();
  });
});
