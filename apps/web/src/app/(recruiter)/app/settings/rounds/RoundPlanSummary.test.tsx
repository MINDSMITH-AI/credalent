/** @vitest-environment jsdom */
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import type { PlanRound } from '@credalent/interviews';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { useRoundsDisclosure } from '@/features/round-plan/hooks/useRoundsDisclosure.ts';
import { RoundPlanSummary } from '@/features/round-plan/components/RoundPlanSummary.tsx';

// AIV-P1-292: a job's rounds folded to one line on its Interviews tab, "Edit rounds" opening the editor in place.
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);

const round = (name: string | null): PlanRound => ({ name, format: 'video_call', competencyIds: null });
const three = [round('Technical'), round('System design'), round('Hiring owner')];

function Tab({ rounds, canEdit = true }: { rounds: PlanRound[]; canEdit?: boolean }) {
  const disclosure = useRoundsDisclosure(rounds.length);
  return (
    <RoundPlanSummary rounds={rounds} canEdit={canEdit} {...disclosure}>
      <h2 id="round-plan-title" tabIndex={-1}>
        Interview rounds editor
      </h2>
    </RoundPlanSummary>
  );
}
const show = (rounds: PlanRound[], canEdit = true) =>
  render(
    <IntlProvider {...intl}>
      <Tab rounds={rounds} canEdit={canEdit} />
    </IntlProvider>,
  );

describe('Scenario: Interviews list first', () => {
  it('reads the rounds in one line with "Edit rounds", the editor folded away', () => {
    show(three);
    expect(screen.getByText('3 rounds: Technical, System design, Hiring owner')).toBeTruthy();
    const edit = screen.getByRole('button', { name: 'Edit rounds' });
    expect(edit.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('heading', { name: 'Interview rounds editor' })).toBeNull();
  });

  it('names an unnamed round by its place', () => {
    show([round(null), round('Hiring owner')]);
    expect(screen.getByText('2 rounds: Round 1, Hiring owner')).toBeTruthy();
  });

  it('offers "Show rounds" to a member who only reads them', () => {
    show(three, false);
    expect(screen.getByRole('button', { name: 'Show rounds' })).toBeTruthy();
  });
});

describe('Scenario: Edit rounds expands in place', () => {
  it('opens the editor, moves the focus into it and says it is expanded', async () => {
    show(three);
    const edit = screen.getByRole('button', { name: 'Edit rounds' });
    await userEvent.click(edit);
    expect(edit.getAttribute('aria-expanded')).toBe('true');
    const editor = screen.getByRole('heading', { name: 'Interview rounds editor' });
    expect(document.activeElement).toBe(editor);
  });
});

describe('Scenario: A job with no rounds opens the editor', () => {
  it('starts expanded without taking the focus', () => {
    show([]);
    expect(screen.getByText('No rounds yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit rounds' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Interview rounds editor' })).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });
});
