// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SkillTag } from '../domain/draft.ts';
import { SkillTags } from './SkillTags.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

// AIV-P1-670 Feature: Skills shown as tags on each competency. Synthetic cast: the Meridian Digital job of the artboard.
const competency = 'Ships AI features to customers';
const tags = [
  { rowId: 'r1', key: 'genai', source: 'platform', name: 'GenAI' },
  { rowId: 'r1', key: 'llms', source: 'platform', name: 'LLMs' },
  { rowId: 'r1', key: null, source: 'platform', name: 'Card dispute flows' },
] as const;
const show = (shown: readonly SkillTag[] = tags) => {
  const onAdd = vi.fn();
  const onRemove = vi.fn();
  const onPick = vi.fn();
  render(
    <IntlProvider {...intl}>
      <SkillTags
        competency={competency}
        tags={shown}
        options={['Prompting', 'GenAI']}
        onAdd={onAdd}
        onRemove={onRemove}
        onPick={onPick}
      />
    </IntlProvider>,
  );
  return { onAdd, onRemove, onPick };
};

describe('Scenario: Drafted skills appear as tags under their competency', () => {
  it('lists each tag, and marks one the catalogue lacks', () => {
    show();
    const list = screen.getByRole('list', { name: `Skills for ${competency}` });
    expect(list.textContent).toContain('GenAI');
    expect(list.textContent).toContain('LLMs');
    expect(screen.getByText('not in the catalogue')).toBeTruthy();
  });
});

describe('Scenario: Remove a skill tag with the keyboard', () => {
  it('tabs to "Remove LLMs" and Enter removes it', async () => {
    const { onRemove } = show();
    const remove = screen.getByRole('button', { name: 'Remove LLMs' });
    await userEvent.tab();
    await userEvent.tab();
    expect(document.activeElement).toBe(remove);
    await userEvent.keyboard('{Enter}');
    expect(onRemove).toHaveBeenCalledWith('LLMs');
  });
});

describe('Scenario: Add a skill from the catalogue, or one it does not have', () => {
  it('opens a box that suggests the catalogue, and adds what is typed', async () => {
    const { onAdd } = show();
    await userEvent.click(screen.getByRole('button', { name: `Add a skill to ${competency}` }));
    expect(document.querySelectorAll('datalist option')).toHaveLength(2);
    await userEvent.type(screen.getByRole('combobox', { name: `Skill to add to ${competency}` }), 'Prompting{Enter}');
    expect(onAdd).toHaveBeenCalledWith('Prompting');
    // The box closes once it is added.
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});

// AIV-P1-696 Feature: each competency has its group of skills, with suggestions to pick.
describe('Scenario: Suggested skills wait for the recruiter to pick them', () => {
  const suggested = {
    rowId: 'r1',
    key: null,
    source: 'platform',
    name: 'Conversation design',
    suggested: true,
  } as const;

  it('shows a suggestion as a button apart from the kept skills, and picking it says which one', async () => {
    const { onPick } = show([...tags, suggested]);
    expect(screen.getByRole('list', { name: `Skills for ${competency}` }).textContent).not.toContain(
      'Conversation design',
    );
    // AIV-P1-698 Scenario: Suggestions fold to one line: the chip shows only once the line is opened.
    expect(screen.queryByRole('button', { name: `Add Conversation design to ${competency}` })).toBeNull();
    const line = screen.getByRole('button', { name: `1 suggested skill for ${competency}` });
    expect(line.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(line);
    expect(onPick).not.toHaveBeenCalled();
    const pick = screen.getByRole('button', { name: `Add Conversation design to ${competency}` });
    await userEvent.click(pick);
    expect(onPick).toHaveBeenCalledWith('Conversation design');
  });

  it('says a competency has no skill yet, pointing to suggestions only when there are some', () => {
    show([suggested]);
    expect(screen.getByText('No skills yet. Pick a suggestion or add one.')).toBeTruthy();
    expect(screen.queryByRole('list', { name: `Skills for ${competency}` })).toBeNull();
    cleanup();
    show([]);
    expect(screen.getByText('No skills yet. Add one.')).toBeTruthy();
  });
});

describe('Scenario: Picking one suggestion keeps the rest open (AIV-P1-698)', () => {
  it('moves the focus to the next suggestion', async () => {
    const offered = ['Conversation design', 'Workflow automation'].map((name) => ({
      rowId: 'r1',
      key: null,
      source: 'platform' as const,
      name,
      suggested: true as const,
    }));
    show([...tags, ...offered]);
    await userEvent.click(screen.getByRole('button', { name: `2 suggested skills for ${competency}` }));
    await userEvent.click(screen.getByRole('button', { name: `Add Conversation design to ${competency}` }));
    expect(document.activeElement?.getAttribute('aria-label')).toBe(`Add Workflow automation to ${competency}`);
  });
});

describe('Scenario: A competency with no skills shows its suggestions, with add all (AIV-P1-698)', () => {
  it('lists them open and adds each on one click', async () => {
    const offered = ['Conversation design', 'Workflow automation'].map((name) => ({
      rowId: 'r1',
      key: null,
      source: 'platform' as const,
      name,
      suggested: true as const,
    }));
    const { onPick } = show(offered);
    await userEvent.click(screen.getByRole('button', { name: `Add all 2 to ${competency}` }));
    expect(onPick.mock.calls).toEqual([['Conversation design'], ['Workflow automation']]);
  });
});
