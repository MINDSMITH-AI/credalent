// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskOffer } from '@/features/members/domain/join.ts';
import { AskToJoin } from './AskToJoin.tsx';

// AIV-P2-218: "Ask to join Meridian Talent" on the no-workspace page. Who is offered it, and what asking stores, is
// tests/integration/src/ask-to-join.test.ts.
const ask = vi.hoisted(() => vi.fn(async (_input: unknown): Promise<unknown> => ({ error: null })));
vi.mock('@/features/members/services/askToJoin.ts', () => ({ askToJoin: ask }));
afterEach(cleanup);
beforeEach(() => {
  ask.mockReset().mockResolvedValue({ error: null });
});

const offer = (name: string, waiting = false): AskOffer => ({
  workspaceId: name,
  waiting,
  ask: `Ask to join ${name}`,
  waitingText: `Your request to join ${name} is waiting for an answer.`,
});
const labels = {
  list: 'Your company’s workspaces',
  lead: 'Someone there answers your request.',
  sending: 'Asking…',
  errors: { tooMany: 'You asked several times.', failed: 'That did not go through.' },
};
const page = (...offers: AskOffer[]) => <AskToJoin offers={offers} labels={labels} />;

describe('asking to join', () => {
  it('asks once, by keyboard, then says the request is waiting; no axe violation', async () => {
    const sent = Promise.withResolvers<unknown>();
    ask.mockReturnValueOnce(sent.promise);
    const { container, rerender } = render(page(offer('Meridian Talent')));
    expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
    await userEvent.tab();
    await userEvent.keyboard('{Enter}{Enter}');
    expect(ask.mock.calls).toEqual([[{ workspaceId: 'Meridian Talent' }]]);
    expect(screen.getByRole('button').textContent).toBe('Asking…');
    sent.resolve({ error: null });
    rerender(page(offer('Meridian Talent', true)));
    expect(screen.getByRole('status').textContent).toBe(
      'Your request to join Meridian Talent is waiting for an answer.',
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(labels.lead)).toBeNull();
  });

  it('two workspaces of one company are each asked by name', async () => {
    render(page(offer('Meridian Talent', true), offer('Meridian Labs')));
    await userEvent.click(screen.getByRole('button', { name: 'Ask to join Meridian Labs' }));
    expect(ask.mock.calls).toEqual([[{ workspaceId: 'Meridian Labs' }]]);
  });

  it.each([
    ['too many asks', { error: 'tooMany' }, 'You asked several times.'],
    ['a lost connection', null, 'That did not go through.'],
  ])('%s is said, and the button is ready again', async (_case, answer, said) => {
    if (answer) ask.mockResolvedValue(answer);
    else ask.mockRejectedValue(new Error('offline'));
    render(page(offer('Meridian Talent')));
    await userEvent.click(screen.getByRole('button'));
    expect((await screen.findByRole('alert')).textContent).toBe(said);
    await waitFor(() => expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(false));
  });
});
