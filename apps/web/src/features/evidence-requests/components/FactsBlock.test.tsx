// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FactsBlockView } from '../domain/facts.ts';
import { FactsBlock } from './FactsBlock.tsx';

// AIV-P2-163: the request form's "Practical facts" block, plain props.
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (facts: FactsBlockView) =>
  render(
    <IntlProvider {...intl}>
      <FactsBlock facts={facts} />
    </IntlProvider>,
  );

describe('FactsBlock', () => {
  it('lists each fact as a checkbox, ticked when asked, and says the answers are never scored', async () => {
    const onToggle = vi.fn();
    show({ chosen: ['notice'], status: null, onToggle });
    expect(screen.getByRole('region', { name: 'Practical facts' })).toBeTruthy();
    expect(screen.getByText(/never scored, never sent to the AI/)).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'Notice period' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Salary expectation' }) as HTMLInputElement).checked).toBe(false);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Salary expectation' }));
    expect(onToggle).toHaveBeenCalledWith('salary', true);
    // Never a protected trait.
    expect(document.body.textContent).not.toMatch(/\b(?:nationality|age|gender|photo)\b/i);
  });

  it('says a saved change sent nothing, and why a change did not go through', () => {
    const { rerender } = show({ chosen: [], status: 'saved', onToggle: vi.fn() });
    expect(screen.getByText('Saved. Nothing was sent.')).toBeTruthy();
    rerender(
      <IntlProvider {...intl}>
        <FactsBlock facts={{ chosen: [], status: 'alreadySent', onToggle: vi.fn() }} />
      </IntlProvider>,
    );
    expect(screen.getByText('This request was sent already. Nothing was changed.')).toBeTruthy();
  });
});
