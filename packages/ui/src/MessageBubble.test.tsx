// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, expect, it } from 'vitest';
import { MessageBubble } from './MessageBubble.tsx';

afterEach(cleanup);

it('shows the text, who wrote it and its action; only the other side has an avatar', async () => {
  const { container } = render(
    <ol aria-label="Conversation">
      <MessageBubble mine={false} name="Rania Khalil" meta="Rania K, 10:14">
        Synthetic: try again now.
      </MessageBubble>
      <MessageBubble mine name="Layla Haddad" meta="You, 10:20" actions={<button type="button">Remove text</button>}>
        Synthetic: it works.
      </MessageBubble>
    </ol>,
  );
  const [theirs, mine] = screen.getAllByRole('listitem');
  expect(theirs?.textContent).toBe('RKSynthetic: try again now.Rania K, 10:14');
  expect(mine?.textContent).toBe('Synthetic: it works.You, 10:20Remove text');
  expect(within(mine as HTMLElement).getByRole('button', { name: 'Remove text' })).toBeTruthy();
  const { violations } = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  expect(violations).toEqual([]);
});
