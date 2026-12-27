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

describe('RowActions in a dense table (AIV-P1-530)', () => {
  // jsdom computes no layout: this holds the class that makes them 36 px there, and 44 px everywhere else.
  it('are 36 px only inside data-dense with a fine pointer, for buttons and links alike', () => {
    render(
      <RowActions
        actions={[
          { id: 'open', label: 'Open', icon: <svg />, link: <a href="#x">{''}</a> },
          { id: 'archive', label: 'Archive', icon: <svg /> },
        ]}
      />,
    );
    for (const control of [screen.getByRole('link'), screen.getByRole('button')])
      expect(control.className.split(' ')).toEqual(
        expect.arrayContaining(['size-11', 'pointer-coarse:min-h-11', 'in-data-dense:pointer-fine:size-9']),
      );
  });
});

describe('PageContainer (AIV-P1-530)', () => {
  it('is the page landmark when asked, with one frame', () => {
    render(<PageContainer as="main">content</PageContainer>);
    expect(screen.getByRole('main').className).toContain('gap-6');
    expect(screen.getByRole('main').className).toContain('max-w-page');
  });

  // AIV-P1-763: the operator console's tables reach the window's edge.
  it('compact takes the whole width and marks the page for its header', () => {
    render(
      <PageContainer as="main" compact>
        content
      </PageContainer>,
    );
    expect(screen.getByRole('main').className).not.toContain('max-w-page');
    expect(screen.getByRole('main').hasAttribute('data-compact')).toBe(true);
  });
});
