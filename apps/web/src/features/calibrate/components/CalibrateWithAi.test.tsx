// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CalibrateCard } from '../domain/calibrate.ts';
import type { DraftView } from '../domain/draft.ts';
import { CalibrateButton, CalibrateWithAi } from './CalibrateWithAi.tsx';

// Owner, 19 Dec 2026: "Calibrate with AI" lives on Ranking. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const six: CalibrateCard[] = [
  {
    candidateId: 'sara',
    rank: 1,
    name: 'Sara Al Qahtani',
    backedScore: 68,
    reason: null,
    view: null,
    text: '',
    others: [],
  },
];
const drafts = (over: Partial<DraftView> = {}): DraftView => ({
  status: 'idle',
  cards: [],
  confirmable: true,
  onDraft: vi.fn(),
  onDiscard: vi.fn(),
  onConfirm: vi.fn(async () => undefined),
  onEdit: vi.fn(),
  onLeaveOut: vi.fn(),
  onChoose: vi.fn(),
  onReason: vi.fn(),
  ...over,
});
const show = (draft: DraftView) =>
  render(
    <IntlProvider {...intl}>
      <CalibrateButton draft={draft} />
      <CalibrateWithAi six={six} draft={draft} />
    </IntlProvider>,
  );

describe('CalibrateWithAi', () => {
  it('asks for the drafts on press, as a secondary button', async () => {
    const draft = drafts();
    show(draft);
    const button = screen.getByRole('button', { name: 'Calibrate with AI' });
    await userEvent.click(button);
    expect(draft.onDraft).toHaveBeenCalledOnce();
  });

  it('says a failed draft failed and offers it again', () => {
    show(drafts({ status: 'failed' }));
    expect(screen.getByRole('alert').textContent).toMatch(/could not draft/);
    expect(screen.getByRole('button', { name: 'Calibrate with AI' })).toBeTruthy();
  });

  it('holds nothing until "Confirm all": the open preview replaces the button', () => {
    show(
      drafts({
        status: 'open',
        cards: [{ candidateId: 'sara', draft: null, view: 'agree', text: '', editing: false }],
      }),
    );
    expect(screen.queryByRole('button', { name: 'Calibrate with AI' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Confirm all' })).toBeTruthy();
  });
});
