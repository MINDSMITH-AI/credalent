import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Empty } from './Empty.tsx';

describe('Empty', () => {
  it('loading is busy skeleton bars and a polite label, with no spinner and no text content', () => {
    const { container } = render(
      <Empty title="No candidates yet" loading loadingLabel="Loading candidates">
        They appear here.
      </Empty>,
    );
    expect(container.firstElementChild?.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('Loading candidates').tagName).toBe('OUTPUT');
    expect(container.querySelectorAll('.bg-score-track').length).toBeGreaterThan(1);
    expect(container.querySelector('.animate-spin, .animate-pulse, [role="progressbar"]')).toBeNull();
    expect(screen.queryByText('They appear here.')).toBeNull();
  });

  it('error names what failed, says whether anything was lost and retries by mouse, Enter and Space', async () => {
    const onRetry = vi.fn();
    render(
      <Empty
        title="We could not load candidates"
        error={{ icon: <svg />, retryLabel: 'Try again', onRetry, lost: 'Nothing was lost.' }}
      >
        The connection dropped.
      </Empty>,
    );
    expect(screen.getByText('Nothing was lost.')).toBeTruthy();
    const retry = screen.getByRole('button', { name: 'Try again' });
    await userEvent.click(retry);
    retry.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    expect(onRetry).toHaveBeenCalledTimes(3);
  });

  it('no results offers Clear filters and the action is reachable by keyboard', async () => {
    const onClear = vi.fn();
    render(<Empty title="No candidates match “Round 2”" noResults={{ clearLabel: 'Clear filters', onClear }} />);
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(onClear).toHaveBeenCalledOnce();
  });

  it('keeps the plain empty state: title, sentence, action', () => {
    render(
      <Empty title="No jobs yet" action={<button type="button">Add a job</button>}>
        Jobs appear here.
      </Empty>,
    );
    expect(screen.getByRole('heading', { name: 'No jobs yet' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add a job' })).toBeTruthy();
  });
});
