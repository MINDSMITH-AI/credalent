// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AuthorshipRow } from '../domain/authorshipChecks.ts';
import { AuthorshipChecks } from './AuthorshipChecks.tsx';

// AIV-P1-106: the panel's states and the wording of every outcome, from stored numbers only. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const line = (
  name: string,
  repository: string,
  outcome: AuthorshipRow['check']['outcome'],
  counts: AuthorshipRow['check']['counts'] = null,
  request: AuthorshipRow['request'] = undefined,
): AuthorshipRow => ({
  key: `${name}-${repository}`,
  candidateId: name,
  name,
  repository,
  check: { outcome, counts },
  request,
});
const own = { totalCommits: 460, authoredCommits: 412, generatedOnlyCommits: 0, truncated: false };

const view = (rows: AuthorshipRow[], onAskLive?: (row: AuthorshipRow) => void) => {
  const rendered = render(
    <IntlProvider {...intl}>
      <AuthorshipChecks view={{ status: 'ready', rows }} onAskLive={onAskLive} />
    </IntlProvider>,
  );
  // Closed by default: the panel opens behind its own button.
  const show = screen.queryByRole('button', { name: 'Show authorship checks' });
  if (show) fireEvent.click(show);
  return rendered;
};

describe('AuthorshipChecks', () => {
  it('shows each outcome as a word, with its reason from the stored numbers', () => {
    view([
      line('Sara Al Qahtani', 'llm-eval-harness', 'own', own),
      line('Priya Nair', 'ticket-router', 'unclear', { ...own, authoredCommits: 150, totalCommits: 160 }),
      line('Huda Al Mansoori', 'rag-kit', 'small', { ...own, authoredCommits: 3, totalCommits: 18 }),
      line('Maria Santos', 'big-repo', 'own', {
        ...own,
        totalCommits: 5000,
        generatedOnlyCommits: 38,
        truncated: true,
      }),
      line('Omar Al Suwaidi', 'rag-kit', 'fork'),
      line('Rana Malik', 'eval-notebook', 'checking'),
      line('Arjun Menon', 'queue-library', 'shared', { ...own, authoredCommits: 83, totalCommits: 249 }),
      line('Daniel Novak', 'support-search', 'check_live'),
    ]);
    const lines = screen.getAllByRole('listitem');
    expect(lines[0]?.textContent).toContain('Their own work');
    expect(lines[0]?.textContent).toContain('Authored 412 of 460 commits.');
    expect(lines[1]?.textContent).toContain('Authorship unclear');
    expect(lines[1]?.textContent).toContain('Authored 150 of 160 commits. GitHub account ownership is unclear.');
    expect(lines[2]?.textContent).toContain('Small share of the work');
    expect(lines[2]?.textContent).toContain('Authored 3 of 18 commits. Counts as supporting evidence only.');
    expect(lines[3]?.textContent).toContain('Authored 412 of the newest 5,000 commits, 38 only touch generated files.');
    expect(lines[4]?.textContent).toContain('Not their work');
    expect(lines[4]?.textContent).toContain('Forked code is not counted as the candidate’s work.');
    expect(lines[5]?.textContent).toContain('Being checked');
    expect(lines[5]?.textContent).toContain('Reading the commit history…');
    expect(lines[6]?.textContent).toContain('Shared work');
    expect(lines[6]?.textContent).toContain('Authored 83 of 249 commits.');
    expect(lines[7]?.textContent).toContain('Check live');
    expect(lines[7]?.textContent).toContain('This repository is private or no longer exists.');
    // No pronoun, no claim of a second source or of anyone having been asked.
    expect(screen.getByRole('region', { name: 'Authorship checks' }).textContent).not.toMatch(
      /\b(her|his|she|he)\b|confirmed|has been asked/i,
    );
  });

  // AIV-P1-459: no commit matched is an unknown, not a small share, and the reason promises nothing a login would change.
  it.each([
    [{ ...own, authoredCommits: 0, totalCommits: 17 }, 'Authored 0 of 17 commits. No commit could be matched'],
    [{ ...own, authoredCommits: 0, totalCommits: 0 }, 'Authored 0 of 0 commits. No commit could be matched'],
    [
      { ...own, authoredCommits: 3, totalCommits: 17, generatedOnlyCommits: 3 },
      'Authored 3 of 17 commits, 3 only touch generated files. No commit beyond generated files could be matched',
    ],
  ])('shows a read with no commit matched to the candidate as "Authorship unclear" (%j)', (counts, reason) => {
    view([line('Tarek Mansour', 'feature-store', 'unmatched', counts)]);
    const row = screen.getByRole('listitem');
    expect(row.textContent).toContain('Authorship unclear');
    expect(row.textContent).toContain(`${reason} to the candidate, so none of this repository counts.`);
    expect(row.textContent).not.toMatch(/Small share|supporting evidence|confirm/i);
  });

  it('offers the walk-through only for a private or deleted repository or one with no commit matched, and presses nothing by itself', async () => {
    const onAskLive = vi.fn();
    const daniel = line('Daniel Novak', 'support-search', 'check_live');
    const tarek = line('Tarek Mansour', 'feature-store', 'unmatched', { ...own, authoredCommits: 0, totalCommits: 17 });
    view(
      [
        line('Omar Al Suwaidi', 'rag-kit', 'fork'),
        line('Huda Al Mansoori', 'rag-kit', 'small', { ...own, authoredCommits: 3, totalCommits: 18 }),
        daniel,
        tarek,
      ],
      onAskLive,
    );
    const asks = screen.getAllByRole('button', { name: /^Ask them to walk through it live/ });
    expect(screen.getAllByRole('button')).toHaveLength(3);
    expect(onAskLive).not.toHaveBeenCalled();
    await userEvent.click(asks[0] as HTMLElement);
    await userEvent.click(asks[1] as HTMLElement);
    expect(onAskLive.mock.calls).toEqual([[daniel], [tarek]]);
  });

  it('shows a sent request’s stored state and date instead of the action, and none for a hiring owner', () => {
    view(
      [
        line('Daniel Novak', 'support-search', 'check_live', null, {
          status: 'sent',
          sentAt: '2026-12-08T06:00:00.000Z',
          state: 'sentByEmail',
        }),
      ],
      vi.fn(),
    );
    expect(screen.queryByRole('button', { name: /^Ask them/ })).toBeNull();
    expect(within(screen.getByRole('listitem')).getByText(/^Sent .*8 Dec/)).toBeTruthy();
    cleanup();
    view([line('Daniel Novak', 'support-search', 'check_live')]);
    expect(screen.queryByRole('button', { name: /^Ask them/ })).toBeNull();
  });

  it('says so when nothing is linked yet, and shows its own retry on an error', async () => {
    view([]);
    expect(screen.getByText(/^No repositories linked yet\./)).toBeTruthy();
    cleanup();
    const onRetry = vi.fn();
    render(
      <IntlProvider {...intl}>
        <AuthorshipChecks view={{ status: 'error', onRetry }} />
      </IntlProvider>,
    );
    expect(screen.getByRole('alert').textContent).toContain('We could not load the authorship checks.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('opens and closes behind one button, counts what needs review, and groups the reads by candidate', () => {
    render(
      <IntlProvider {...intl}>
        <AuthorshipChecks
          view={{
            status: 'ready',
            rows: [
              line('Maria Santos', 'rag-notebook', 'unclear', own),
              line('Maria Santos', 'vector-cache', 'own', own),
              line('Daniel Novak', 'support-search', 'check_live'),
              line('Omar Al Suwaidi', 'rag-kit', 'fork'),
            ],
          }}
          onAskLive={vi.fn()}
        />
      </IntlProvider>,
    );
    expect(screen.getByText('3 sources need review')).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Show authorship checks' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const groups = screen.getAllByRole('listitem');
    expect(groups).toHaveLength(3);
    expect(groups[0]?.textContent).toContain('Maria Santos2 repositories');
    expect(groups[0]?.textContent).toContain('Authorship unclear');
    expect(groups[0]?.textContent).toContain('Work attributable to the candidate');
    expect(groups[1]?.textContent).toContain('1 repository · 1 live walkthrough to ask for');
    expect(groups[1]?.textContent).toContain('Repository unavailable');
    expect(groups[1]?.textContent).toContain('Live walkthrough required');
    expect(groups[2]?.textContent).toContain('Forked repository');
    // Unavailable or unclear work is a gap, never called dishonest.
    expect(screen.getByText(/not a sign of dishonesty/)).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Authorship checks' }).textContent).not.toMatch(
      /\b(lied|lying|fraud|cheat)/i,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Hide authorship checks' }));
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('shows a skeleton and announces the loading', () => {
    render(
      <IntlProvider {...intl}>
        <AuthorshipChecks view={{ status: 'loading' }} />
      </IntlProvider>,
    );
    expect(screen.getByText('Loading the authorship checks…')).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
  });
});
