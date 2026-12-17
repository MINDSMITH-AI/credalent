// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SuggestedSkills } from './SuggestedSkills.tsx';

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const ui = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

// AIV-P1-560 Scenario: The draft only proposes catalogue skills.
describe('SuggestedSkills', () => {
  const skills = [
    {
      key: 'rag_evaluation',
      source: 'platform' as const,
      name: 'RAG evaluation',
      competency: 'Retrieval design',
      ticked: false,
    },
    {
      key: 'acme_ranking',
      source: 'workspace' as const,
      name: 'Acme ranking',
      competency: 'Retrieval design',
      ticked: true,
    },
  ];

  it('lists each skill unticked until the recruiter ticks it, marks a private one, and ticking calls back', async () => {
    const onToggle = vi.fn();
    ui(<SuggestedSkills skills={skills} forReview={0} onToggle={onToggle} />);
    expect(screen.getByRole('checkbox', { name: 'RAG evaluation, under Retrieval design' })).toHaveProperty(
      'checked',
      false,
    );
    expect(screen.getByRole('checkbox', { name: 'Acme ranking, under Retrieval design' })).toHaveProperty(
      'checked',
      true,
    );
    expect(screen.getByText('Private to this workspace')).toBeTruthy();
    await userEvent.click(screen.getByRole('checkbox', { name: 'RAG evaluation, under Retrieval design' }));
    expect(onToggle).toHaveBeenCalledWith('rag_evaluation');
  });

  it('says "1 suggestion needs platform review" for a name outside the catalogue, and "2 suggestions need…"', () => {
    const { rerender } = ui(<SuggestedSkills skills={[]} forReview={1} onToggle={vi.fn()} />);
    expect(screen.getByText('1 suggestion needs platform review')).toBeTruthy();
    rerender(
      <IntlProvider {...intl}>
        <SuggestedSkills skills={[]} forReview={2} onToggle={vi.fn()} />
      </IntlProvider>,
    );
    expect(screen.getByText('2 suggestions need platform review')).toBeTruthy();
  });

  it('draws nothing when there is nothing to say', () => {
    const { container } = ui(<SuggestedSkills skills={[]} forReview={0} onToggle={vi.fn()} />);
    expect(container.textContent).toBe('');
  });
});
