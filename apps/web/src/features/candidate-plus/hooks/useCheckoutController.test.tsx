// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutStep } from '../domain/checkout.ts';
import { useCheckoutController } from './useCheckoutController.ts';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('../services/startPlusCheckout.ts', () => ({ startPlusCheckout: vi.fn() }));

const startPlusCheckout = vi.fn();
const leaveTo = vi.fn();
type Step = Exclude<CheckoutStep, 'already_plus'>;
const mount = (step: Step = 'order') =>
  renderHook((s: Step) => useCheckoutController(s, { startPlusCheckout, leaveTo }), { initialProps: step });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe('useCheckoutController (AIV-P4-004)', () => {
  it('leaves for Stripe’s page and stays pressed', async () => {
    startPlusCheckout.mockResolvedValue({ url: 'https://checkout.stripe.example/c/1' });
    const { result } = mount();
    await act(() => result.current.onPay());
    expect(leaveTo).toHaveBeenCalledWith('https://checkout.stripe.example/c/1');
    expect(result.current.pending).toBe(true);
  });
  it.each([
    ['confirming', '/candidates/plus/checkout?paid=1'],
    ['already_plus', '/candidates/me?plus=already'],
  ])('%s opens no payment page', async (answer, to) => {
    startPlusCheckout.mockResolvedValue(answer);
    const { result } = mount();
    await act(() => result.current.onPay());
    expect(router.push).toHaveBeenCalledWith(to);
    expect(leaveTo).not.toHaveBeenCalled();
  });
  it.each(['failed', 'nothing_due'])('%s says so and can be tried again', async (answer) => {
    startPlusCheckout.mockResolvedValue(answer);
    const { result } = mount();
    await act(() => result.current.onPay());
    expect(result.current).toMatchObject({ failed: answer, pending: false });
  });
  it('a failed renewal already paid is confirmed on this page, and polls until Plus is back', async () => {
    startPlusCheckout.mockResolvedValue('confirming');
    const { result, rerender } = mount('past_due');
    await act(() => result.current.onPay());
    expect(result.current.step).toBe('confirming');
    expect(router.push).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(2000));
    expect(router.refresh).toHaveBeenCalledOnce();
    rerender('paid');
    expect(result.current.step).toBe('paid');
  });
  it('a request that never arrived says so too', async () => {
    startPlusCheckout.mockRejectedValue(new Error('offline'));
    const { result } = mount();
    await act(() => result.current.onPay());
    expect(result.current.failed).toBe('failed');
  });
  it('reads the plan again while confirming, and stops once it is paid', () => {
    const { rerender } = mount('confirming');
    act(() => vi.advanceTimersByTime(4000));
    expect(router.refresh).toHaveBeenCalledTimes(2);
    rerender('paid');
    act(() => vi.advanceTimersByTime(10_000));
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });
});
