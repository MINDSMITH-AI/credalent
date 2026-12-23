import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LockedButton, LockedState } from './Locked.tsx';

afterEach(cleanup);
const violations = async (container: Element) =>
  (await axe.run(container, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } }))
    .violations;

describe('LockedState', () => {
  it('has the title as its heading, what to do and a way back, and no axe violation', async () => {
    const { container } = render(
      <LockedState title="Not in your plan" level={1} action={<button type="button">Your packs</button>}>
        Ask your workspace admin.
      </LockedState>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Not in your plan' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Your packs' })).toBeTruthy();
    expect(await violations(container)).toEqual([]);
  });
});

describe('LockedButton', () => {
  it('is focusable, says it is disabled and why, and does nothing on click or keys', async () => {
    const submit = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    const user = userEvent.setup();
    const { container } = render(
      <form onSubmit={submit}>
        <LockedButton reason="10 of 10 members.">Invite member</LockedButton>
      </form>,
    );
    await user.tab();
    const button = screen.getByRole('button', { name: 'Invite member', description: '10 of 10 members.' });
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    await user.click(button);
    expect(submit).not.toHaveBeenCalled();
    expect(await violations(container)).toEqual([]);
  });
});
