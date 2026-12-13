// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsAreas, type SettingsArea } from './SettingsAreas.tsx';

// AIV-P1-516: the six areas start closed; a section's address opens the area that holds it.
// jsdom draws no layout, so it has no scrollIntoView.
Element.prototype.scrollIntoView = vi.fn();
afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const areas: SettingsArea[] = ['workspace', 'people'].map((id) => ({
  id,
  title: id,
  meta: `${id} meta`,
  icon: null,
  sections: [id, `${id}-inner`],
  toggleLabel: `Show details, ${id}`,
  children: <p id={`${id}-inner`}>{id} body</p>,
}));
const agent = { prompt: 'Ask Credalent, or let your agent do it', suggestion: 'Invite a recruiter' };

describe('SettingsAreas', () => {
  it('starts every area closed and opens one on its toggle, by keyboard too', async () => {
    render(<SettingsAreas areas={areas} agent={agent} />);
    const toggle = screen.getByRole('button', { name: 'Show details, people' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.focus();
    await userEvent.keyboard('{Enter}');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Show details, workspace' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('opens the area that holds the section the address names', () => {
    window.location.hash = '#people-inner';
    render(<SettingsAreas areas={areas} agent={agent} />);
    expect(screen.getByRole('button', { name: 'Show details, people' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Show details, workspace' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('opens the area when the address changes on the page, and not again on a re-render', async () => {
    const { rerender } = render(<SettingsAreas areas={areas} agent={agent} />);
    const toggle = screen.getByRole('button', { name: 'Show details, people' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    window.location.hash = '#people';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.waitFor(() => expect(toggle.getAttribute('aria-expanded')).toBe('true'));
    await userEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    // The same areas again (a save refreshed the page): the address does not reopen what was closed.
    rerender(<SettingsAreas areas={[...areas]} agent={agent} />);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('asks only when the page wires onAsk', async () => {
    const onAsk = vi.fn();
    render(<SettingsAreas areas={areas} agent={agent} onAsk={onAsk} />);
    await userEvent.click(screen.getByRole('button', { name: 'Invite a recruiter' }));
    expect(onAsk).toHaveBeenCalledWith('Invite a recruiter');
  });
});
