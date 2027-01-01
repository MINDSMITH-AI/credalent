// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ManagePlusModel, MyPlan, PlanState } from '../domain/plan.ts';
import { PlusSummary } from './PlusSummary.tsx';
import { Subscription } from './Subscription.tsx';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  h.onSale = null;
});

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const h = vi.hoisted(() => ({ onSale: null as boolean | null }));
vi.mock('../domain/checkout.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../domain/checkout.ts')>();
  return {
    ...actual,
    // Null is the real rule: nothing new is sold (AIV-P1-802).
    get PLUS_ON_SALE() {
      return h.onSale ?? actual.PLUS_ON_SALE;
    },
  };
});

const until = new Date('2026-12-18T00:00:00.000Z');
const plan = (state: PlanState, paid = true): MyPlan => ({ state, until, paid });
const [onCancel, onResume] = [vi.fn(), vi.fn()];

/** The page or the line, with the dialog's open state held here as the controller holds it. */
function Page({ of, plan: mine, failed }: { of: 'page' | 'line'; plan: MyPlan; failed: ManagePlusModel['failed'] }) {
  const [open, onOpenChange] = useState(false);
  const model: ManagePlusModel = { open, onOpenChange, pending: false, failed, onCancel, onResume };
  return of === 'page' ? (
    <Subscription plan={mine} price="AED 49" model={model} />
  ) : (
    <PlusSummary plan={mine} model={model} />
  );
}
const show = (of: 'page' | 'line', mine: MyPlan, failed: ManagePlusModel['failed'] = null) =>
  render(
    <IntlProvider {...intl}>
      <Page of={of} plan={mine} failed={failed} />
    </IntlProvider>,
  );
const button = (name: string) => screen.getByRole('button', { name });
const violations = async (element: Element) =>
  (await axe.run(element, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })).violations;

describe('Manage plan (AIV-P4-006)', () => {
  it('Scenario: Cancel and keep Plus: the dialog says until when, and only its button cancels', async () => {
    show('page', plan('renews'));
    expect(screen.getByText('Plus renews on 18 December 2026')).toBeDefined();
    fireEvent.click(button('Cancel Plus'));
    const dialog = screen.getByRole('dialog', { name: 'Cancel Plus?' });
    expect(within(dialog).getByText('You keep Plus until 18 December 2026')).toBeDefined();
    expect(onCancel).not.toHaveBeenCalled();
    expect(await violations(dialog)).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel Plus' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('"Keep Plus" closes the dialog and cancels nothing', () => {
    show('page', plan('renews'));
    fireEvent.click(button('Cancel Plus'));
    fireEvent.click(button('Keep Plus'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('Scenario: Cancel fails at Stripe', () => {
    show('page', plan('renews'), 'cancel');
    fireEvent.click(button('Cancel Plus'));
    expect(screen.getByRole('alert').textContent).toBe('We could not cancel just now. Nothing has changed. Try again.');
  });

  it('Scenario: a cancelled Plus is resumed from My applications', async () => {
    const { container } = show('line', plan('ending'));
    expect(screen.getByText('Plus ends on 18 December 2026')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Manage plan' }).getAttribute('href')).toBe('/candidates/plus');
    fireEvent.click(button('Resume Plus'));
    expect(onResume).toHaveBeenCalledOnce();
    expect(await violations(container)).toEqual([]);
  });

  it('a complimentary Plus has nothing to resume or cancel, and no price', () => {
    show('page', plan('ending', false));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/AED/)).toBeNull();
  });

  it('after Plus ended, nothing is offered to buy and no tool is named while none is built (AIV-P1-802)', () => {
    show('line', plan('ended'));
    expect(screen.getByText('Plus ended on 18 December 2026')).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Start Plus' })).toBeNull();
    expect(screen.queryByText(/gap report|tailored|interview/i)).toBeNull();
  });

  it('once Plus is on sale, an ended Plus can be started again', () => {
    h.onSale = true;
    show('line', plan('ended'));
    expect(screen.getByRole('link', { name: 'Start Plus' }).getAttribute('href')).toBe('/candidates/plus/checkout');
  });

  it('a renewal that failed can be paid or cancelled, and the dialog says it ends now', async () => {
    const { container } = show('page', plan('past_due'));
    expect(screen.getByRole('link', { name: 'Pay with another card' })).toBeDefined();
    expect(await violations(container)).toEqual([]);
    fireEvent.click(button('Cancel Plus'));
    expect(screen.getByText(/so Plus ends now/)).toBeDefined();
    expect(screen.getByRole('dialog').textContent).not.toContain('You keep Plus until');
  });

  it('after leaving the payment page, My applications says Plus has not started and sells nothing', () => {
    show('line', plan('pending', false));
    expect(screen.getByText('Plus has not started yet')).toBeDefined();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
