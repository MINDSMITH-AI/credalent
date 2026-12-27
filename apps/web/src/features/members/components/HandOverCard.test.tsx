// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '@credalent/ui/testing';
import axe from 'axe-core';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { HandOverCard as HandOverData, HandOverInput } from '../domain/members.ts';
import { HandOverCard } from './HandOverCard.tsx';

// AIV-P2-206: "Hand over the workspace" as the R-Roles artboard draws it, and the states the Gherkin adds. Synthetic cast.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const YARA = '0190d4a2-0000-7000-8000-00000000a002';
const card = (over: Partial<HandOverData> = {}): HandOverData => ({
  owner: 'Ayesha Perera',
  step: 'choose',
  person: null,
  admins: [
    { value: '0190d4a2-0000-7000-8000-00000000a003', label: 'Omar Agency' },
    { value: YARA, label: 'Yara R' },
  ],
  undoEnds: null,
  ...over,
});

/** The card with the state its controller holds (hooks/useHandOverController.test.ts proves the controller). */
function Held({
  data,
  onSend,
  failed,
}: {
  data: HandOverData;
  onSend: (input: HandOverInput) => void;
  failed: boolean;
}) {
  const [choosing, setChoosing] = useState(false);
  const [picked, setSelected] = useState('');
  const selected = (data.admins.find((a) => a.value === picked) ?? data.admins[0])?.value ?? '';
  return (
    <HandOverCard
      card={data}
      choosing={choosing}
      onChoosing={setChoosing}
      selected={selected}
      onSelect={setSelected}
      pending={false}
      failed={failed}
      onSend={onSend}
    />
  );
}
const show = (data: HandOverData, failed = false) => {
  const send = vi.fn();
  const view = render(
    <IntlProvider {...intl}>
      <Held data={data} onSend={send} failed={failed} />
    </IntlProvider>,
  );
  return { ...view, send };
};

describe('Scenario: Hand over', () => {
  it('names the owner, and asks nobody until the owner picks an admin and presses "Ask Yara"', async () => {
    const user = userEvent.setup();
    const { send, container } = show(card());
    expect(screen.getByRole('heading', { name: 'Hand over the workspace' })).toBeTruthy();
    expect(
      screen.getByText('Ayesha Perera is the owner. Only an admin can become the next one, and they must say yes.'),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Choose a new owner' }));
    // The button pressed is gone: the keyboard is on the list it opened.
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'New owner' }));
    expect(screen.getByText('You become an admin. You can undo this for 7 days.')).toBeTruthy();
    await chooseOption(user, screen.getByRole('combobox', { name: 'New owner' }), 'Yara R, admin');
    expect(send).not.toHaveBeenCalled();
    expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Ask Yara R' }));
    expect(send).toHaveBeenCalledExactlyOnceWith({ intent: 'ask', userId: YARA });
  });

  it('works from the keyboard alone, and Cancel asks nobody', async () => {
    const user = userEvent.setup();
    const { send } = show(card());
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Choose a new owner' }));
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'New owner' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('with no admin there is nobody to ask', async () => {
    const user = userEvent.setup();
    show(card({ admins: [] }));
    await user.click(screen.getByRole('button', { name: 'Choose a new owner' }));
    expect(screen.getByText('There is no admin to ask. Make someone an admin first.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Ask/ })).toBeNull();
  });

  it('while waiting, the owner reads that nothing changes and may take the request back', async () => {
    const user = userEvent.setup();
    const { send } = show(card({ step: 'asked', person: 'Yara R' }));
    expect(screen.getByText('You asked Yara R. Nothing changes until they say yes.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Choose a new owner' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Take the request back' }));
    expect(send).toHaveBeenCalledExactlyOnceWith({ intent: 'end' });
  });

  it('the asked admin says yes or no', async () => {
    const user = userEvent.setup();
    const { send } = show(card({ step: 'accept', person: 'Ayesha Perera', admins: [] }));
    expect(
      screen.getByText(
        'Ayesha Perera asked you to become the owner. They become an admin and can undo this for 7 days.',
      ),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Become the owner' }));
    await user.click(screen.getByRole('button', { name: 'No, stay an admin' }));
    expect(send.mock.calls).toEqual([[{ intent: 'accept' }], [{ intent: 'end' }]]);
  });

  it('the old owner sees until when they can undo it', async () => {
    const user = userEvent.setup();
    const data = card({
      owner: 'Yara R',
      step: 'undo',
      person: 'Yara R',
      admins: [],
      undoEnds: '2026-12-08T10:00:00Z',
    });
    const { send } = show(data);
    expect(
      screen.getByText('You handed the workspace over to Yara R. You can undo this until 8 December 2026.'),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Undo the hand-over' }));
    expect(send).toHaveBeenCalledExactlyOnceWith({ intent: 'undo' });
    // Giving the undo up is the old owner's own step: it lets the new owner ask someone else before the 7 days end.
    await user.click(screen.getByRole('button', { name: 'I do not need to undo' }));
    expect(send).toHaveBeenLastCalledWith({ intent: 'end' });
  });

  it('the new owner reads that the old one can still undo, and cannot choose again until then', () => {
    const data = card({
      owner: 'Yara R',
      step: 'wait',
      person: 'Ayesha Perera',
      admins: [],
      undoEnds: '2026-12-08T10:00:00Z',
    });
    show(data);
    expect(
      screen.getByText(
        'Ayesha Perera handed the workspace over to you and can undo it until 8 December 2026. You can choose a new owner after that.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  // S1 of the review: the admins change under an open card, and it must never be left with nothing to press.
  it('an admin made while "Choose a new owner" is open appears, with Ask and Cancel', async () => {
    const user = userEvent.setup();
    const none = card({ admins: [] });
    const { rerender } = show(none);
    await user.click(screen.getByRole('button', { name: 'Choose a new owner' }));
    expect(screen.getByText('There is no admin to ask. Make someone an admin first.')).toBeTruthy();
    rerender(
      <IntlProvider {...intl}>
        <Held data={card()} onSend={vi.fn()} failed={false} />
      </IntlProvider>,
    );
    expect(screen.getByRole('button', { name: 'Ask Omar Agency' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('another admin only reads who the owner is', () => {
    show(card({ step: 'none', admins: [] }));
    expect(screen.getByText(/Ayesha Perera is the owner/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Scenario: The admin asked is gone', () => {
  it('tells the owner the request ended and to choose again', () => {
    show(card({ step: 'ended', person: 'Yara R', admins: [] }));
    expect(screen.getByText('Yara R is no longer an admin here, so your request ended. Choose again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose a new owner' })).toBeTruthy();
  });
});

describe('a step that did not go through', () => {
  it('says nothing was changed', () => {
    show(card({ step: 'accept', person: 'Ayesha Perera' }), true);
    expect(screen.getByRole('alert').textContent).toBe('That did not go through. Nothing was changed. Try again.');
  });
});
