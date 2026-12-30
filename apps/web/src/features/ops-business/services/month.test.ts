import { BusinessError } from '@credalent/ops';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { december } from '../domain/book.fixture.ts';
import { draftOf, SPEND_FIELDS } from '../domain/monthForm.ts';
import { saveMonthFigures } from './month.ts';

// AIV-P2-223: the save's server action, called directly.
const server = vi.hoisted(() => ({
  platformOperator: vi.fn(),
  notInPilot: vi.fn(),
  saveBusinessMonth: vi.fn(),
}));
const revalidatePath = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('@credalent/observability', () => ({ log: { warn } }));
vi.mock('@/server/operator', () => server);

const draft = { ...draftOf('2026-12', december), reason: 'December closing figures' };
beforeEach(() => vi.resetAllMocks());

describe('saveMonthFigures', () => {
  it('saves the whole month as typed, in fils', async () => {
    expect(await saveMonthFigures(draft)).toEqual({});
    expect(server.platformOperator).toHaveBeenCalledWith('business.money');
    const { month, example: _, ...fields } = december;
    expect(server.saveBusinessMonth).toHaveBeenCalledWith({ month, fields, reason: draft.reason });
    expect(revalidatePath).toHaveBeenCalledWith('/ops/business', 'layout');
  });

  // SAFETY: mutation check: removed the action's platformOperator('business.money') -> this test failed
  it('refuses a role without business.money before reading anything', async () => {
    server.platformOperator.mockRejectedValue(Object.assign(new Error('403'), { digest: 'NEXT_HTTP_ERROR;403' }));
    await expect(saveMonthFigures('not even a draft')).rejects.toThrow('403');
    expect(server.saveBusinessMonth).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the action's notInPilot() -> this test failed
  it('is not found while the pilot runs', async () => {
    server.notInPilot.mockImplementation(() => {
      throw new Error('404');
    });
    await expect(saveMonthFigures(draft)).rejects.toThrow('404');
    expect(server.saveBusinessMonth).not.toHaveBeenCalled();
  });

  it('refuses a negative cost, an unknown source and a short reason on the server', async () => {
    expect(await saveMonthFigures({ ...draft, values: { ...draft.values, 'costs.office': '-1' } })).toEqual({
      errors: { 'costs.office': 'amount' },
    });
    expect(await saveMonthFigures({ ...draft, values: { ...draft.values, 'spend.radio': '1' } })).toEqual({
      error: 'invalid',
    });
    expect(await saveMonthFigures({ ...draft, reason: 'short' })).toEqual({ errors: { reason: 'reason' } });
    expect(server.saveBusinessMonth).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the `over_marketing` line from readDraft -> this test failed
  it('refuses marketing spend by source above the sales and marketing cost (AIV-P2-237)', async () => {
    const none = Object.fromEntries(SPEND_FIELDS.map((id) => [id, '']));
    const values = {
      ...draft.values,
      ...none,
      'costs.marketing': '700',
      'spend.search': '1000',
      'spend.partner': '200',
    };
    expect(await saveMonthFigures({ ...draft, values })).toEqual({ errors: { 'costs.marketing': 'over_marketing' } });
    expect(server.saveBusinessMonth).not.toHaveBeenCalled();
    // All of the cost, and no cost typed at all, are both fine.
    expect(await saveMonthFigures({ ...draft, values: { ...values, 'spend.search': '500' } })).toEqual({});
  });

  it('puts a month that has not begun beside the month, and logs a failure without any amount', async () => {
    server.saveBusinessMonth.mockRejectedValueOnce(new BusinessError('month_ahead'));
    expect(await saveMonthFigures(draft)).toEqual({ errors: { month: 'month_ahead' } });
    server.saveBusinessMonth.mockRejectedValueOnce(new Error('124000000'));
    expect(await saveMonthFigures(draft)).toEqual({ error: 'failed' });
    expect(warn).toHaveBeenCalledWith({ area: 'ops', 'error.type': 'Error' }, 'month save failed');
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
