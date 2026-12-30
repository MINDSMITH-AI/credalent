import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Button } from './Button.tsx';
import { FormFooter } from './FormFooter.tsx';

const bar = (props: Partial<Parameters<typeof FormFooter>[0]> = {}) =>
  render(
    <FormFooter
      destructive={<Button>Archive</Button>}
      main={<Button variant="primary">Save</Button>}
      cancel={<Button variant="ghost">Cancel</Button>}
      {...props}
    />,
  );

describe('FormFooter', () => {
  it('shows no error and no unsaved note until they are set', () => {
    bar();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('says "Unsaved changes" on the left, in a status', () => {
    const { container } = bar({ unsaved: 'Unsaved changes' });
    expect(screen.getByRole('status').textContent).toBe('Unsaved changes');
    expect(screen.getByRole('status').parentElement).toBe(container.firstElementChild);
  });

  it('announces a failed save with an icon, in place of the note and the unsaved line', () => {
    bar({ error: 'Nothing was saved. Try again.', unsaved: 'Unsaved changes', note: 'A second person approves.' });
    expect(screen.getByRole('alert').textContent).toBe('Nothing was saved. Try again.');
    expect(screen.getByRole('alert').querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('');
    expect(screen.queryByText('A second person approves.')).toBeNull();
  });

  it('reaches Archive first, then Cancel and the primary Save last, by keyboard', async () => {
    bar();
    const order = ['Archive', 'Cancel', 'Save'];
    for (const name of order) {
      await userEvent.tab();
      expect(document.activeElement).toBe(screen.getByRole('button', { name }));
    }
  });

  it('is one 64 px row: the line that matters on the left, the buttons on the right (AIV-P1-760)', () => {
    const { container } = bar({ note: 'A second person approves before this goes live.' });
    const row = container.firstElementChild;
    expect(row?.className.split(' ')).toEqual(expect.arrayContaining(['min-h-16', 'border-t', 'bg-surface']));
    expect(screen.getByText('A second person approves before this goes live.').parentElement).toBe(row);
    // The buttons' group is pushed to the end.
    expect(screen.getByRole('button', { name: 'Save' }).parentElement?.className.split(' ')).toContain('ms-auto');
  });

  it('carries the mark the signed-in shell fixes to the foot of the window (styles.css `data-page-bar`)', () => {
    const { container } = bar();
    expect(container.firstElementChild?.hasAttribute('data-page-bar')).toBe(true);
  });
});
