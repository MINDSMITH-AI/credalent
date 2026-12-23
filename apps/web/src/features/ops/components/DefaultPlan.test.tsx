// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DefaultPlanView } from '../domain/plans.ts';
import { DefaultPlan } from './DefaultPlan.tsx';

// AIV-P5-042: the default-plan card's preview. Synthetic plans only; the card's keyboard path is PreviewConfirmCard's.
afterEach(cleanup);

const view: DefaultPlanView = {
  name: 'Team',
  isDefault: false,
  current: 'Starter',
  open: true,
  onOpenChange: vi.fn(),
  reason: '',
  onReasonChange: vi.fn(),
  canConfirm: false,
  onConfirm: vi.fn(async () => {}),
  failure: null,
};
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (change: Partial<DefaultPlanView> = {}) =>
  render(
    <IntlProvider {...intl}>
      <DefaultPlan {...view} {...change} />
    </IntlProvider>,
  );

describe('Make default', () => {
  it('previews the plan, what it replaces, and cannot be confirmed without a reason', () => {
    show();
    const dialog = screen.getByRole('dialog', { name: 'Make Team the default plan?' });
    expect(dialog.textContent).toContain('will read the features and limits of Team');
    expect(dialog.textContent).toContain('Starter stops being the default.');
    expect((screen.getByRole('button', { name: 'Confirm' }) as HTMLButtonElement).disabled).toBe(true);
    expect(view.onConfirm).not.toHaveBeenCalled();
  });

  it('says what an unmarked state means, and what removing the mark does', () => {
    show({ current: null });
    expect(screen.getByRole('dialog').textContent).toContain('every feature with no limit');
    cleanup();
    show({ isDefault: true, current: 'Team' });
    expect(screen.getByRole('dialog', { name: 'Remove the default mark from Team?' })).toBeTruthy();
  });
});
