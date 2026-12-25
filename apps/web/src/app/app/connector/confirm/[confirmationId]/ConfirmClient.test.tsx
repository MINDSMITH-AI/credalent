// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfirmView } from '@/features/mcp-confirm/domain/confirm.ts';
import { ConfirmClient } from './ConfirmClient.tsx';

// AIV-P1-548: the confirm page's client part. What the click may do is tests/integration/src/mcp-person-confirm.test.ts.
const confirmChange = vi.hoisted(() => vi.fn());
vi.mock('@/features/mcp-confirm/services/confirmChange.ts', () => ({ confirmChange }));

const ready: ConfirmView = {
  status: 'ready',
  message: 'Prepared in Claude. Nothing has been sent yet.',
  summary: 'Request evidence from Sara Al Qahtani.\nSent to the candidate’s email on file.',
};
const done: ConfirmView = {
  status: 'done',
  message: 'Sent. You can go back to Claude.',
  summary: 'Sent to Sara Al Qahtani.',
};
const labels = {
  preview: 'What happens when you confirm',
  result: 'What happened',
  confirm: 'Confirm',
  confirming: 'Confirming…',
  saveForbidden: 'You do not have access to this. Ask your workspace admin.',
  saveFailed: 'That did not go through. Try again.',
};
const show = (loaded: ConfirmView) => render(<ConfirmClient id="c1" loaded={loaded} labels={labels} />);

beforeEach(() => confirmChange.mockReset());
afterEach(cleanup);

describe('ConfirmClient', () => {
  it('shows the preview and one button; Tab and Enter confirm it, and focus moves to the outcome', async () => {
    confirmChange.mockResolvedValue(done);
    const { container } = show(ready);
    expect(screen.getByRole('status').textContent).toBe(ready.message);
    expect(screen.getByText(/Request evidence from Sara Al Qahtani/)).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect((await axe.run(container)).violations).toEqual([]);
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Confirm' }));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(done.message));
    expect(confirmChange).toHaveBeenCalledExactlyOnceWith('c1');
    expect(document.activeElement).toBe(screen.getByRole('status'));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Sent to Sara Al Qahtani.')).toBeTruthy();
    expect((await axe.run(container)).violations).toEqual([]);
  });

  it('a double click asks once and keeps the outcome', async () => {
    confirmChange.mockResolvedValue(done);
    show(ready);
    await userEvent.dblClick(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(done.message));
    expect(confirmChange).toHaveBeenCalledOnce();
  });

  it.each([
    ['refused since the page opened', { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' }, labels.saveForbidden],
    ['the network failed', new Error('offline'), labels.saveFailed],
  ])('says why a click got no answer and can be tried again: %s', async (_why, error, said) => {
    confirmChange.mockRejectedValueOnce(error).mockResolvedValueOnce(done);
    show(ready);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect((await screen.findByRole('alert')).textContent).toBe(said);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(done.message));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('an expired, used or changed preview offers nothing to confirm', () => {
    show({ status: 'stale', message: 'This preview has expired or changed.', summary: null });
    expect(screen.queryByRole('button')).toBeNull();
  });
});
