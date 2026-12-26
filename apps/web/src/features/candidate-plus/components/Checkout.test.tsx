// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Checkout, type CheckoutProps } from './Checkout.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const show = (step: CheckoutProps['step'], over: Partial<CheckoutProps> = {}) => {
  const props = { step, price: 'AED 49', pending: false, failed: false, onPay: vi.fn(), ...over };
  const view = render(
    <IntlProvider {...intl}>
      <Checkout {...props} />
    </IntlProvider>,
  );
  return { ...props, ...view };
};
const STEPS = ['order', 'unavailable', 'confirming', 'paid', 'past_due'] as const;

describe('Start Credalent Plus (AIV-P4-004)', () => {
  it('Scenario: The order summary matches the plan', () => {
    show('order');
    expect(screen.getByRole('heading', { name: 'Your order' })).toBeDefined();
    expect(screen.getByText('Credalent Plus, monthly')).toBeDefined();
    expect(screen.getByText('AED 49')).toBeDefined();
    expect(screen.getAllByRole('listitem').filter((li) => !li.closest('nav'))).toHaveLength(7);
    expect(screen.getByText('Paying never changes how recruiters rank you.')).toBeDefined();
    expect(
      screen.getByText(
        'Renews at AED 49 each month until you cancel. Cancel any time from My applications. You keep Plus until the end of the paid month.',
      ),
    ).toBeDefined();
  });

  // SAFETY: mutation check: added a card number <input> to the Payment card -> this test failed
  it.each(STEPS)('Scenario: Card details go only to Stripe: %s has nowhere to type one', (step) => {
    const { container } = show(step);
    expect(container.querySelectorAll('input, textarea, select, iframe, form')).toHaveLength(0);
  });

  it('pays with one button, which a second press cannot use', () => {
    const { onPay, rerender } = show('order');
    fireEvent.click(screen.getByRole('button', { name: 'Pay AED 49 and start Plus' }));
    expect(onPay).toHaveBeenCalledOnce();
    rerender(
      <IntlProvider {...intl}>
        <Checkout step="order" price="AED 49" pending failed={false} onPay={onPay} />
      </IntlProvider>,
    );
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Opening the payment page…' }).disabled).toBe(true);
  });

  it('says when the payment page did not open, and that nothing was charged', () => {
    show('order', { failed: true });
    expect(screen.getByRole('alert').textContent).toBe(
      'We could not open the payment page. You have not been charged. Try again.',
    );
  });

  it('Scenario: Webhook is slow: no way to pay again while the payment is confirmed', () => {
    show('confirming');
    expect(screen.getByRole('heading', { name: 'Confirming your payment' })).toBeDefined();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('Scenario: A successful payment is announced', () => {
    show('paid');
    expect(screen.getByRole('status').textContent).toBe('Payment received. You are on Credalent Plus.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('where Plus is not sold there is no pay button', () => {
    show('unavailable');
    expect(screen.getByRole('heading', { name: 'Plus cannot be bought here yet.' })).toBeDefined();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each(STEPS)('%s passes axe', async (step) => {
    const { container } = show(step);
    const { violations } = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(violations).toEqual([]);
  });
});
