// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { emptyBook, fullBook } from '@/features/ops-business/domain/peopleBook.fixture.ts';
import { whatIfView } from '@/features/ops-business/domain/whatIf.ts';
import { WhatIfClient } from './WhatIfClient.tsx';

const save = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@/features/ops-business/services/saveWhatIfGoals.ts', () => ({ saveWhatIfGoals: save }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const violations = async (node: Element) =>
  (await axe.run(node, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })).violations;

describe('What if', () => {
  it('moves a labelled slider, marks the result a projection, starts again, and passes axe', async () => {
    const { container } = show(<WhatIfClient view={whatIfView(fullBook)} />);
    const price = screen.getByRole('slider', { name: 'Price change, %' });
    expect(price.getAttribute('type')).toBe('range');
    const before = screen.getAllByRole('status').map((o) => o.textContent);
    fireEvent.change(price, { target: { value: '10' } });
    expect(price.getAttribute('aria-valuetext')).toBe('+10%');
    expect(screen.getAllByRole('status').map((o) => o.textContent)).not.toEqual(before);
    expect(screen.getAllByText('Projection').length).toBeGreaterThan(2);
    await userEvent.click(screen.getByRole('button', { name: 'Start again' }));
    expect(screen.getAllByRole('status').map((o) => o.textContent)).toEqual(before);
    expect(save).not.toHaveBeenCalled();
    expect(await violations(container)).toEqual([]);
  });

  it('saves goals only after the preview is confirmed with a reason', async () => {
    const user = userEvent.setup();
    show(<WhatIfClient view={whatIfView(fullBook)} />);
    await user.click(screen.getByRole('button', { name: 'Use as goals' }));
    const dialog = screen.getByRole('dialog', { name: 'Preview: goals for January 2027' });
    const confirm = within(dialog).getByRole('button', { name: 'Save goals' });
    expect(confirm).toHaveProperty('disabled', true);
    expect(save).not.toHaveBeenCalled();
    await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Plan for the new year');
    await user.click(confirm);
    expect(save).toHaveBeenCalledExactlyOnceWith({
      goals: expect.objectContaining({ newCompanies: 1, lostCompanies: 0 }),
      reason: 'Plan for the new year',
    });
    expect(await screen.findByText('Saved as the goals for January 2027.')).toBeTruthy();
  });

  it('says what is missing instead of zeros when nobody pays, and when there are no costs', () => {
    show(<WhatIfClient view={whatIfView(emptyBook)} />);
    expect(screen.getByText(/Nobody pays yet/)).toBeTruthy();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(document.body.textContent).not.toContain('AED');
    cleanup();
    show(<WhatIfClient view={whatIfView({ ...fullBook, months: [] })} />);
    expect(screen.getByRole('button', { name: 'Use as goals' })).toHaveProperty('disabled', true);
    expect(screen.getByText(/so profit and the bank cannot be worked out/)).toBeTruthy();
  });
});
