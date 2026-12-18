// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
const show = () => {
  const onAdd = vi.fn();
  const onRemove = vi.fn();
  render(
    <IntlProvider {...intl}>
      <SkillTags
        competency={competency}
        tags={tags}
        options={['Prompting', 'GenAI']}
        onAdd={onAdd}
        onRemove={onRemove}
      />
    </IntlProvider>,
  );
  return { onAdd, onRemove };
};

describe('Scenario: Drafted skills appear as tags under their competency', () => {
  it('lists each tag, and marks one the catalogue lacks as for review', () => {
    show();
    const list = screen.getByRole('list', { name: `Skills for ${competency}` });
    expect(list.textContent).toContain('GenAI');
    expect(list.textContent).toContain('LLMs');
    expect(screen.getByText('for review')).toBeTruthy();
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
