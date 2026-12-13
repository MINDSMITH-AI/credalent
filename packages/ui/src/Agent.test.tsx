import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Agent } from './Agent.tsx';
import { AssistantDrawer } from './AssistantDrawer.tsx';

afterEach(cleanup);

const QUESTION = 'Who is ahead, and how sure are we?';
const asked: string[] = [];

/** The composition a page makes: a suggestion opens the drawer with that question; nothing is applied. */
function Page() {
  const [prompt, setPrompt] = useState<string | null>(null);
  return (
    <>
      <Agent
        prompt="Ask about this page"
        suggestions={[{ id: 'q1', label: QUESTION }]}
        onSelect={() => setPrompt(QUESTION)}
        tool="get_ranking"
      />
      <AssistantDrawer
        title="Ask Credalent"
        context="Senior AI Engineer"
        inputLabel="Question"
        askLabel="Ask"
        closeLabel="Close"
        onAsk={(q) => asked.push(q)}
        open={prompt !== null}
        onOpenChange={(o) => !o && setPrompt(null)}
      >
        <p>{prompt}</p>
      </AssistantDrawer>
    </>
  );
}

describe('Agent opens the assistant drawer (AIV-P1-504)', () => {
  it('pressing a suggestion opens the drawer with that question, and asks nothing by itself', async () => {
    render(<Page />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: QUESTION }));
    const drawer = screen.getByRole('dialog', { name: 'Ask Credalent' });
    expect(drawer.textContent).toContain(QUESTION);
    expect(asked).toEqual([]);
  });
});
