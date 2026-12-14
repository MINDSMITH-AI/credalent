import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageContainer } from './PageContainer.tsx';
import { RowActions } from './RowActions.tsx';

afterEach(cleanup);

describe('RowActions (AIV-P1-530)', () => {
  it('draws icon-only actions, each named for its row, as buttons or the given link', async () => {
    const archive = vi.fn();
    render(
      <RowActions
        actions={[
          { id: 'open', label: 'Open', name: 'Open Sara Al Qahtani', icon: <svg />, link: <a href="#x">{''}</a> },
          { id: 'archive', label: 'Archive', name: 'Archive Sara Al Qahtani', icon: <svg />, onClick: archive },
        ]}
      />,
    );
    const open = screen.getByRole('link', { name: 'Open Sara Al Qahtani' });
    expect(open.getAttribute('href')).toBe('#x');
    expect(open.textContent).toBe('');
    const button = screen.getByRole('button', { name: 'Archive Sara Al Qahtani' });
    expect(button.textContent).toBe('');
    await userEvent.click(button);
    expect(archive).toHaveBeenCalledOnce();
  });
});

describe('PageContainer (AIV-P1-530)', () => {
  it('is the page landmark when asked, with one frame', () => {
    render(<PageContainer as="main">content</PageContainer>);
    expect(screen.getByRole('main').className).toContain('gap-6');
  });
});
