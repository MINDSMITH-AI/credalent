// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Pager } from './Pager.tsx';

afterEach(cleanup);

const words = { label: 'Pages', previousLabel: 'Previous', nextLabel: 'Next' };

describe('Pager', () => {
  it('moves by keyboard and stops at the ends', async () => {
    const onPage = vi.fn();
    render(<Pager {...words} page={0} pages={3} onPage={onPage} summary="1–10 of 23" status="Page 1 of 3" />);
    expect((screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(true);
    screen.getByRole('button', { name: 'Next' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onPage).toHaveBeenCalledWith(1);
  });

  it('draws no controls for a single page', () => {
    render(<Pager {...words} page={0} pages={1} onPage={() => {}} summary="1–4 of 4" status="Page 1 of 1" />);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.getByText('1–4 of 4')).toBeTruthy();
  });

  it('links each step for a server-paged list and disables the end step', () => {
    render(<Pager {...words} page={0} pages={3} hrefFor={(p) => `?page=${p + 1}`} status="Page 1 of 3" />);
    expect(screen.getByRole('link', { name: 'Next' }).getAttribute('href')).toBe('?page=2');
    expect((screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
