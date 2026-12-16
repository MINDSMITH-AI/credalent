import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Button } from './Button.tsx';
import { FormFooter } from './FormFooter.tsx';

const bar = (props: Partial<Parameters<typeof FormFooter>[0]> = {}) =>
  render(
    <FormFooter destructive={<Button>Archive</Button>} {...props}>
      <Button variant="ghost">Cancel</Button>
      <Button>Save draft</Button>
      <Button variant="primary">Publish version</Button>
    </FormFooter>,
  );

describe('FormFooter', () => {
  it('shows no error and no unsaved note until they are set', () => {
    bar();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('announces the failed save first, and the unsaved note in a status', () => {
    bar({ error: 'Nothing was saved. Try again.', unsaved: 'Unsaved changes' });
    expect(screen.getByRole('alert').textContent).toBe('Nothing was saved. Try again.');
    expect(screen.getByRole('alert').querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Unsaved changes');
  });

  it('reaches Archive first, then Cancel, the secondary and the primary last, by keyboard', async () => {
    bar();
    const order = ['Archive', 'Cancel', 'Save draft', 'Publish version'];
    for (const name of order) {
      await userEvent.tab();
      expect(document.activeElement).toBe(screen.getByRole('button', { name }));
    }
  });
});
