// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SuggestionController, SuggestionView } from '../domain/suggestion.ts';
import { SuggestedChange } from './SuggestedChange.tsx';

// AIV-P2-072: the section's states with plain props. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const SUGGESTED: SuggestionView = {
  status: 'suggested',
  rubricVersionId: '0190d4a2-0000-7000-8000-000000000002',
  version: 2,
  raised: [{ name: 'Product judgement', from: 15, to: 20 }],
  lowered: [{ name: 'Python service engineering', points: 5 }],
  weights: [],
  views: [
    { candidateId: 'rana', userId: 'layla' },
    { candidateId: 'rana', userId: 'hassan' },
  ],
  drafted: 1,
  moves: [{ name: 'Rana Malik', from: 19, to: 8 }],
  topThreeSame: true,
};
const controller = (view: SuggestionView, more: Partial<SuggestionController> = {}): SuggestionController => ({
  view,
  pending: false,
  error: null,
  onPropose: vi.fn(),
  onKeep: vi.fn(),
  ...more,
});
const show = (c: SuggestionController, canPropose = true) =>
  render(
    <IntlProvider {...intl}>
      <SuggestedChange controller={c} canPropose={canPropose} />
    </IntlProvider>,
  );
const section = () => screen.getByRole('region', { name: 'Suggested scoring guide change' });

describe('Scenario: The suggestion and its effect', () => {
  it('says what moves, from how many reasons and how many an AI drafted, and the effect on the ranking', () => {
    show(controller(SUGGESTED));
    expect(section().textContent).toContain('From your two disagreements · 1 drafted by AI');
    expect(section().textContent).toContain(
      'Product judgement from 15% to 20%, taking 5% from Python service engineering.',
    );
    expect(section().textContent).toContain('Effect: Rana Malik moves from #19 to #8. The top three stay the same.');
  });

  it('"Propose as scoring guide version 3" and "Keep version 2" are icon-only, named by their words', async () => {
    const c = controller(SUGGESTED);
    show(c);
    const propose = screen.getByRole('button', { name: 'Propose as scoring guide version 3' });
    const keep = screen.getByRole('button', { name: 'Keep version 2' });
    for (const button of [propose, keep]) {
      expect(button.textContent).toBe('');
      expect(button.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
    }
    await userEvent.click(propose);
    await userEvent.click(keep);
    expect([c.onPropose, c.onKeep].map((f) => vi.mocked(f).mock.calls.length)).toEqual([1, 1]);
  });

  it('shows a hiring owner the suggestion without the buttons', () => {
    show(controller(SUGGESTED), false);
    expect(section().textContent).toContain('Product judgement from 15%');
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Scenario: Propose a new version', () => {
  it('says where version 3 went and that version 2 stays in force', () => {
    show(controller({ status: 'proposed', version: 3, inForce: 2, owner: 'Head of Engineering' }));
    expect(screen.getByRole('status').textContent).toBe(
      'Version 3 sent to Head of Engineering for approval. Version 2 stays in force until then.',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('moves focus to the section when the choice replaces the buttons, and only then', () => {
    const sent: SuggestionView = { status: 'proposed', version: 3, inForce: 2, owner: null };
    const { rerender } = show(controller(SUGGESTED));
    const heading = screen.getByRole('heading', { name: 'Suggested scoring guide change' });
    rerender(
      <IntlProvider {...intl}>
        <SuggestedChange controller={controller(sent)} canPropose />
      </IntlProvider>,
    );
    expect(document.activeElement).toBe(heading);
    cleanup();
    // A later visit that opens on the choice leaves focus where it is.
    show(controller(sent));
    expect(document.activeElement).toBe(document.body);
  });

  it('names nobody when the job has no hiring owner', () => {
    show(controller({ status: 'proposed', version: 3, inForce: 2, owner: null }));
    expect(screen.getByRole('status').textContent).toBe(
      'Version 3 sent for approval. Version 2 stays in force until then.',
    );
  });

  it('keeps the suggestion and says why when the scoring guide changed since', () => {
    show(controller(SUGGESTED, { error: 'stale' }));
    expect(screen.getByRole('alert').textContent).toBe(
      'The scoring guide changed since this suggestion. Reload the page to see it.',
    );
    expect(screen.getByRole('button', { name: 'Propose as scoring guide version 3' })).toBeTruthy();
  });
});

describe('Scenario: Keep the current version', () => {
  it('says the version is kept and nothing changed', () => {
    show(controller({ status: 'kept', version: 2 }));
    expect(screen.getByRole('status').textContent).toBe('Version 2 kept. Nothing changed.');
  });
});

describe('Scenario: The model output is rejected when it does not hold', () => {
  it('says no change is suggested', () => {
    show(controller({ status: 'none' }));
    expect(section().textContent).toContain('No scoring guide change suggested.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says the reasons are being read while the server works', () => {
    show(controller({ status: 'loading' }));
    expect(section().getAttribute('aria-busy')).toBe('true');
    expect(section().textContent).toContain('Reading your reasons…');
  });
});
