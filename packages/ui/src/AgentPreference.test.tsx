import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Agent, AgentPreferenceProvider } from './Agent.tsx';
import { PageHeader } from './PageHeader.tsx';
import { Button } from './Button.tsx';

afterEach(cleanup);

const saved: boolean[] = [];

function Page({ start = false }: { start?: boolean }) {
  const [hidden, setHidden] = useState(start);
  return (
    <AgentPreferenceProvider
      value={{
        hidden,
        onChange: (next) => {
          saved.push(next);
          setHidden(next);
        },
        hideLabel: 'Hide Ask Credalent',
        showLabel: 'Ask Credalent',
        hiddenHint: 'Bring it back from the page header.',
        alsoLabel: 'Your agent can also:',
      }}
    >
      <PageHeader title="Jobs" actions={<Button>Add a job</Button>} />
      <Agent
        prompt="Ask Credalent, or let your agent do it"
        suggestions={[{ id: 'a', label: 'Which job is furthest behind?' }]}
        onSelect={() => {}}
        actions={['List your jobs']}
      />
    </AgentPreferenceProvider>
  );
}

describe('the assistant strip can be hidden and brought back (AIV-P1-530)', () => {
  it('closes by keyboard, moves focus to the header button that restores it, and keeps only the flag', async () => {
    saved.length = 0;
    render(<Page />);
    screen.getByRole('button', { name: 'Hide Ask Credalent' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByText('Which job is furthest behind?')).toBeNull();
    const reopen = screen.getByRole('button', { name: 'Ask Credalent' });
    expect(document.activeElement).toBe(reopen);
    // Left of the page's own buttons, in the header.
    expect(reopen.parentElement?.hasAttribute('data-agent-reopen')).toBe(true);
    await userEvent.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Which job is furthest behind?' }));
    expect(saved).toEqual([true, false]);
  });

  it('starts hidden when the person hid it before, without taking focus', () => {
    render(<Page start />);
    expect(screen.queryByText('Which job is furthest behind?')).toBeNull();
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: 'Ask Credalent' }));
  });

  it('names what an agent can also do as words, not as buttons', () => {
    render(<Page />);
    expect(screen.getByText('List your jobs').closest('button')).toBeNull();
  });
});
