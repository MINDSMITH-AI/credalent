// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AlertLinesClient } from './AlertLinesClient.tsx';

// AIV-P5-024: the alert lines and their change on the preview-confirm card.
const save = vi.fn(async () => {});
vi.mock('@/features/ops/services/alertLines.ts', () => ({ saveAlertLines: (...args: []) => save(...args) }));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);

const draw = (canChange: boolean) =>
  render(
    <IntlProvider {...intl}>
      <AlertLinesClient lines={{ agreementMin: 70, overridesMax: 25, disputesMax: 2 }} canChange={canChange} />
    </IntlProvider>,
  );

describe('Alert lines', () => {
  it('shows the three lines, with no change control for a role that may only read', () => {
    draw(false);
    for (const text of ['70%', '25%', 'More than 2']) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change alert lines' })).toBeNull();
  });

  // SAFETY: mutation check: `canConfirm: next !== null` (no reason asked) -> this test failed
  it('Scenario: Change an alert line: previews 25% to 30% and saves only with a reason', async () => {
    const { baseElement } = draw(true);
    fireEvent.click(screen.getByRole('button', { name: 'Change alert lines' }));
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    fireEvent.change(screen.getByRole('textbox', { name: /Overrides above/ }), { target: { value: '30' } });
    expect(screen.getByText('Overrides above: 25% → 30%')).toBeTruthy();
    expect(confirm.hasAttribute('disabled') || confirm.getAttribute('aria-disabled') === 'true').toBe(true);
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', { name: /Reason/ }), {
      target: { value: 'Pilot customers still tuning rubrics' },
    });
    const found = await axe.run(baseElement, { rules: { 'color-contrast': { enabled: false } } });
    expect(found.violations).toEqual([]);
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.getByText('Alert lines saved.')).toBeTruthy());
    expect(save).toHaveBeenCalledExactlyOnceWith({
      lines: { agreementMin: 70, overridesMax: 30, disputesMax: 2 },
      reason: 'Pilot customers still tuning rubrics',
    });
  });
});
