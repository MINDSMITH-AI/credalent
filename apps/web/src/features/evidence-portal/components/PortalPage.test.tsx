// @vitest-environment jsdom
import type { PortalView } from '@credalent/evidence';
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { tap } from '@credalent/ui/testing';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ACCENTS, type BrandingView } from '@/features/branding/domain/branding.ts';
import { NO_DETAILS } from '@/features/candidate-apply/domain/practicalDetails.ts';
import type { ItemState, PortalModel, SentModel } from '../domain/portal.ts';
import { PortalGone, PortalPage, PortalSent } from './PortalPage.tsx';

// AIV-P1-041: the portal's lines for a link already answered and for a link past its cap of files. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const C1 = '0190d4a2-0000-7000-8000-0000000c0e01';
const page: PortalView = {
  jobTitle: 'Senior AI Engineer',
  candidateName: 'Youssef Aziz',
  message: null,
  items: [
    {
      competencyId: C1,
      itemId: 'item-1',
      names: ['Cost and reliability'],
      claim: 'I cut cost per request by 40%.',
      listedProfile: false,
      ask: false,
      link: false,
    },
  ],
  answers: [],
  answered: false,
  confirmLogin: false,
  login: null,
  questions: [],
  questionAnswers: [],
  facts: [],
};
const item = (over: Partial<ItemState> = {}): ItemState => ({
  link: '',
  note: '',
  interview: false,
  fileId: null,
  upload: { phase: 'idle' },
  tooLarge: false,
  ...over,
});
const model = (over: Partial<PortalModel> = {}): PortalModel => ({
  preview: false,
  ready: true,
  account: false,
  linkConsent: null,
  onLinkConsent: vi.fn(),
  items: { [C1]: item() },
  questions: {},
  guard: { asking: false, onKeepEditing: vi.fn(), onDiscard: vi.fn() },
  onQuestion: vi.fn(),
  onQuestionFile: vi.fn(),
  facts: NO_DETAILS,
  factsErrors: {},
  onFacts: vi.fn(),
  phase: 'editing',
  missing: { items: [], questions: [] },
  formRef: { current: null },
  accept: '.pdf',
  rest: { open: 0, declined: 0, onDecline: vi.fn() },
  onLink: vi.fn(),
  onInterview: vi.fn(),
  onNote: vi.fn(),
  onFile: vi.fn(),
  onSave: vi.fn(),
  onSend: vi.fn(),
  login: null,
  proofMessage: null,
  onProve: vi.fn(),
  ...over,
});
const show = (m: PortalModel, p = page) =>
  render(
    <IntlProvider {...intl}>
      <PortalPage page={p} model={m} />
    </IntlProvider>,
  );

describe('the portal page: saved with a practical fact filled in', () => {
  const kept = 'Practical details are kept only once you send.';
  it('says the fact is not kept, and says nothing of it otherwise', () => {
    show(model({ phase: 'saved', facts: { ...NO_DETAILS, location: 'Sharjah' } }), { ...page, facts: ['location'] });
    expect(screen.getByText(new RegExp(kept))).toBeTruthy();
    cleanup();
    show(model({ phase: 'saved' }), { ...page, facts: ['location'] });
    expect(screen.queryByText(new RegExp(kept))).toBeNull();
  });
});

// AIV-P1-777: what is on screen is what is sent, and leaving with unsent work asks first.
describe('the portal page: unsent work', () => {
  // SAFETY: mutation check: removed `autoComplete="off"` from the form -> this test failed
  it('turns off the browser’s own restoring of values on the form, and no field of an item overrides it', () => {
    const { container } = show(model({}));
    const form = container.querySelector('form');
    expect(form?.getAttribute('autocomplete')).toBe('off');
    expect(form?.querySelector('[autocomplete]')).toBeNull();
  });

  it('asks before leaving: Keep editing has the focus, Escape keeps, Discard leaves, and axe passes', async () => {
    const guard = { asking: true, onKeepEditing: vi.fn(), onDiscard: vi.fn() };
    show(model({ guard }));
    const dialog = screen.getByRole('dialog', { name: 'Leave without saving?' });
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect((await axe.run(dialog, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
    expect(guard.onDiscard).toHaveBeenCalledOnce();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(guard.onKeepEditing).toHaveBeenCalledOnce();
  });
});

// AIV-P2-165: WCAG 2.2 3.3.1, each missing field is named at the field, not only under the button.
describe('the portal page: a send with an item left empty', () => {
  // SAFETY: mutation check: dropped `aria-invalid={missing || undefined}` on the item's link -> this test failed
  it('marks the item’s link field invalid, described by its own error line', () => {
    show(model({ phase: 'incomplete', missing: { items: [C1], questions: [] } }));
    const link = screen.getByRole('textbox', { name: 'Link to the work' });
    expect(link.getAttribute('aria-invalid')).toBe('true');
    const error = document.getElementById(link.getAttribute('aria-describedby') ?? '');
    expect(error?.textContent).toBe(
      'Add a link, a file or a note, or tick that you would rather walk through it in the interview.',
    );
    expect(error?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('marks nothing before a send', () => {
    show(model({}));
    expect(screen.getByRole('textbox', { name: 'Link to the work' }).hasAttribute('aria-invalid')).toBe(false);
  });
});

describe('the portal page', () => {
  it('heads the page with the shared Logo, linking home (AIV-P1-451)', () => {
    show(model({}));
    const home = screen.getByRole('link', { name: 'Credalent' });
    expect(home.getAttribute('href')).toBe('/');
    expect(home.querySelector('rect')?.getAttribute('class')).toBe('fill-brand');
  });

  it('a send after the request was answered says so, and shows no thank-you', () => {
    show(model({ phase: 'answered' }));
    expect(
      screen.getByText('Your evidence has already gone to the hiring team. You do not need to send it again.'),
    ).toBeTruthy();
    expect(screen.queryByText(/^Thank you/)).toBeNull();
  });

  it('an upload past the link\'s cap of files shows the "share a link instead" message', () => {
    show(model({ items: { [C1]: item({ upload: { phase: 'error', message: 'tooMany' } }) } }));
    expect(screen.getByText('This request has taken as many files as it can. Share a link instead.')).toBeTruthy();
  });
});

// AIV-P1-210: a GitHub profile the CV lists that Credalent could not read is its own slot.
describe('Scenario: The candidate gives a repository link in its own slot', () => {
  const E1 = '0190d4a2-0000-7000-8000-0000000e0e01';
  const withProfile = {
    ...page,
    candidateName: 'Maria Santos',
    items: [
      ...page.items,
      {
        competencyId: C1.replace('e01', 'e02'),
        itemId: 'item-2',
        names: ['Arabic NLP'],
        claim: 'I built a Gulf Arabic evaluation set.',
        listedProfile: false,
        ask: false,
        link: false,
      },
      {
        competencyId: E1,
        itemId: E1,
        names: [],
        claim: 'maria-santos-credalent-example',
        listedProfile: true,
        ask: false,
        link: false,
      },
    ],
  };
  const items = Object.fromEntries(withProfile.items.map((i) => [i.competencyId, item()]));

  it('the heading counts it, and item 3 has its title, "You told us:", the note, a link field and the interview choice', () => {
    const m = model({ items });
    show(m, withProfile);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Maria, show us the work behind three things you told us',
    );
    const slot = screen.getByRole('region', { name: '3. A public repository of your own work' });
    expect(slot.textContent).toContain('You told us:');
    expect(slot.textContent).toContain('GitHub profile github.com/maria-santos-credalent-example');
    expect(slot.textContent).toContain('Your CV lists a GitHub profile we could not open.');
    // A repository link, not a file.
    expect(slot.querySelector('input[type="file"]')).toBeNull();
    const link = within(slot).getByRole('textbox', { name: 'Link to the work' });
    fireEvent.change(link, { target: { value: 'https://github.com/maria-santos-credalent-example/rag-eval-harness' } });
    expect(m.onLink).toHaveBeenCalledWith(E1, 'https://github.com/maria-santos-credalent-example/rag-eval-harness');
    fireEvent.click(
      within(slot).getByRole('checkbox', {
        name: 'I cannot share this. I would rather walk through it in the interview.',
      }),
    );
    expect(m.onInterview).toHaveBeenCalledWith(E1, true);
    // The listed profile takes a link, not a note.
    expect(within(slot).queryByRole('textbox', { name: /short note/ })).toBeNull();
  });
});

describe('Scenario: The upload page note (AIV-P1-286)', () => {
  it('each item has an optional note field, labelled, with its limit and that it is read as her own account', () => {
    const m = model();
    show(m);
    const note = screen.getByRole('textbox', { name: 'A short note on how you did it (optional)' });
    expect(note.getAttribute('maxlength')).toBe('2000');
    expect(
      note.getAttribute('aria-describedby') &&
        document.getElementById(note.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Up to 2,000 characters. A note is read as your own account until the work behind it is seen.');
    fireEvent.change(note, { target: { value: 'I built the eval harness for Gulf Arabic.' } });
    expect(m.onNote).toHaveBeenCalledWith(C1, 'I built the eval harness for Gulf Arabic.');
  });
});

const sentModel = (over: Partial<SentModel> = {}): SentModel => ({
  phase: 'idle',
  onAsk: vi.fn(),
  onCancel: vi.fn(),
  onConfirm: vi.fn(),
  ...over,
});

const question = (required: boolean): PortalView['questions'][number] => ({
  id: 'q-1',
  type: 'short_text',
  label: 'Which payment rails have you shipped on?',
  help: null,
  required,
  options: [],
  competencyId: null,
  competencyName: null,
  task: null,
  minutes: null,
  aiPolicy: null,
});

describe('Scenario: Deletion on request (AIV-P1-042): a link already answered', () => {
  const sent: PortalView = {
    ...page,
    answered: true,
    answers: [{ competencyId: C1, link: null, fileId: 'f1', interview: false }],
  };
  const showSent = (m: SentModel, p = sent) =>
    render(
      <IntlProvider {...intl}>
        <PortalSent page={p} model={m} branding={null} />
      </IntlProvider>,
    );

  it('offers only "Delete what I sent", and nothing of what was sent', () => {
    const m = sentModel();
    showSent(m);
    expect(screen.getByRole('heading', { level: 1, name: 'Your evidence has gone to the hiring team' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send to the hiring team' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Delete what I sent' }));
    expect(m.onAsk).toHaveBeenCalled();
  });

  it('asks before deleting: "Delete it" confirms, "Keep it" goes back', () => {
    const m = sentModel({ phase: 'confirming' });
    showSent(m);
    expect(screen.getByRole('group', { name: 'Delete what you sent? This cannot be undone.' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete it' }));
    expect(m.onConfirm).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(m.onCancel).toHaveBeenCalled();
  });

  // AIV-P1-767: "Delete it" opens at once, just under the button pressed, and there is no way back.
  // SAFETY: mutation check: `onePress` taken off "Delete it" -> both cases failed
  it.each([
    [
      'double click',
      (ask: HTMLElement, yes: () => HTMLElement) => {
        fireEvent.click(ask, { detail: 1 });
        fireEvent.click(yes(), { detail: 2 });
      },
    ],
    [
      'double tap',
      async (ask: HTMLElement, yes: () => HTMLElement) => {
        await tap(ask);
        await tap(yes());
      },
    ],
  ])('a %s on "Delete what I sent" deletes nothing', async (_, gesture) => {
    const onConfirm = vi.fn();
    function Asking() {
      const [phase, setPhase] = useState<SentModel['phase']>('idle');
      return (
        <IntlProvider {...intl}>
          <PortalSent
            page={sent}
            model={sentModel({ phase, onConfirm, onAsk: () => setPhase('confirming') })}
            branding={null}
          />
        </IntlProvider>
      );
    }
    render(<Asking />);
    await gesture(screen.getByRole('button', { name: 'Delete what I sent' }), () =>
      screen.getByRole('button', { name: 'Delete it' }),
    );
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('once deleted, says so and offers nothing more; so does a link whose answers were deleted before', () => {
    showSent(sentModel({ phase: 'deleted' }));
    expect(screen.getByRole('status').textContent).toBe('What you sent has been deleted.');
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    showSent(sentModel(), { ...sent, answers: [] });
    expect(screen.getByRole('status').textContent).toBe('What you sent has been deleted.');
  });

  // AIV-P2-233: an empty submission is not always a deleted one.
  const DELETED = 'What you sent has been deleted.';
  const NOTHING = 'There is nothing to delete here.';
  const FACTS_STAY =
    'Any practical details you gave stay on your application for Senior AI Engineer. They are not deleted from this page.';
  const empty: PortalView = { ...page, answered: true, items: [] };

  // SAFETY: mutation check: `deleted` true whenever nothing is left, as before -> both rows failed
  it.each<[string, Partial<PortalView>]>([
    ['the practical facts', { facts: ['notice'] }],
    ['optional questions, left empty', { questions: [question(false)] }],
  ])('a sent request for only %s is not called deleted', (_, asked) => {
    showSent(sentModel(), { ...empty, ...asked });
    expect(screen.queryByText(DELETED)).toBeNull();
    expect(screen.getByText(NOTHING)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete what I sent' })).toBeNull();
  });

  it.each<[string, Partial<PortalView>]>([
    ['a competency item', { items: page.items }],
    ['a required question', { questions: [question(true)] }],
  ])('a deleted answer to %s still reads as deleted when the link is opened again', (_, asked) => {
    showSent(sentModel(), { ...empty, ...asked });
    expect(screen.getByRole('status').textContent).toBe(DELETED);
    expect(screen.queryByText(NOTHING)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each<[string, SentModel['phase'], PortalView]>([
    ['with nothing else asked', 'idle', { ...empty, facts: ['notice'] }],
    ['before deleting', 'idle', { ...sent, facts: ['notice'] }],
    ['after deleting', 'deleted', { ...sent, facts: ['notice'] }],
    ['after a failed deletion', 'failed', { ...sent, facts: ['notice'] }],
  ])('says the practical details stay on the application: %s', (_, phase, p) => {
    showSent(sentModel({ phase }), p);
    expect(screen.getByText(FACTS_STAY)).toBeTruthy();
    expect(screen.queryByText(DELETED) !== null).toBe(phase === 'deleted');
  });

  it('a request without practical facts does not mention them', () => {
    showSent(sentModel());
    expect(screen.getByRole('button', { name: 'Delete what I sent' })).toBeTruthy();
    expect(screen.queryByText(/practical details/)).toBeNull();
  });

  it('a failed deletion says so in words, and that nothing was changed (AIV-P1-405)', () => {
    showSent(sentModel({ phase: 'failed' }));
    expect(screen.getByText('We could not delete this yet. Nothing was changed. Try again.')).toBeTruthy();
  });
});

describe('GitHub proof', () => {
  it('offers sign-in and no editable login, and lets a candidate retry after cancelling', () => {
    const onProve = vi.fn();
    show(model({ onProve, proofMessage: 'cancelled' }), { ...page, confirmLogin: true });
    expect(screen.queryByRole('textbox', { name: /GitHub/ })).toBeNull();
    expect(screen.getByText('GitHub sign-in was cancelled. Nothing was recorded.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with GitHub' }));
    expect(onProve).toHaveBeenCalledOnce();
  });
  it('shows the proven login and no action', () => {
    show(model({ login: 'maria-credalent-example' }), { ...page, confirmLogin: true });
    expect(screen.getByText('GitHub account confirmed: maria-credalent-example')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in with GitHub' })).toBeNull();
  });
  it('offers nothing on other requests', () => {
    show(model());
    expect(screen.queryByRole('button', { name: 'Sign in with GitHub' })).toBeNull();
  });
});

const brand = (accent: BrandingView['accent'], logoSrc: string | null = null): BrandingView => ({
  name: 'Gulf Talent Partners',
  accent,
  logoSrc,
  brandColor: null,
  onBrand: null,
});
const branded = (branding: BrandingView | null, m = model()) =>
  render(
    <IntlProvider {...intl}>
      <PortalPage page={page} model={m} branding={branding} />
    </IntlProvider>,
  );

// AIV-P2-079: the upload page carries the link's workspace branding on every accent; evidence and scores never take it.
describe('Feature: Branded candidate pages', () => {
  for (const accent of ACCENTS)
    it(`Scenario: The upload page, and Accent never touches evidence or scores: "${accent}"`, () => {
      branded(brand(accent));
      const banner = screen.getByRole('banner');
      const tile = within(banner).getByRole('img', { name: 'Gulf Talent Partners logo' });
      expect(tile.textContent).toBe('GT');
      expect(tile.className).toContain(`bg-accent-${accent}`);
      expect(within(banner).getByText('Gulf Talent Partners')).toBeTruthy();
      const link = within(banner).getByRole('link', { name: 'powered by Credalent' });
      expect(link.className).toContain(`text-accent-${accent}`);
      expect(within(banner).getByText('Evidence request · Senior AI Engineer')).toBeTruthy();
      // The candidate's own claim is quoted plainly with the amber chip, never highlighted (AGENTS.md 1.6).
      const main = screen.getByRole('main');
      expect(main.querySelector('mark')).toBeNull();
      expect(within(main).getAllByText('Your own words, not yet checked')[0]).toBeTruthy();
      expect(main.querySelector(ACCENTS.map((a) => `[class*="accent-${a}"]`).join())).toBeNull();
      expect(screen.queryByText('Credalent', { exact: true })).toBeNull();
      // The accent scope for the primary button and links (styles.css); the claim is outside it.
      // SAFETY: mutation check: dropped data-accent from PortalFrame -> this test failed
      expect(document.querySelector(`[data-accent="${accent}"]`)?.contains(main)).toBe(true);
    });

  it('draws the stored logo through the link, and the answered page keeps the branding', () => {
    branded(brand('teal', `/r/${'A'.repeat(43)}/logo`));
    expect(screen.getByRole('img', { name: 'Gulf Talent Partners logo' }).getAttribute('src')).toBe(
      `/r/${'A'.repeat(43)}/logo`,
    );
    cleanup();
    render(
      <IntlProvider {...intl}>
        <PortalSent page={{ ...page, answered: true }} model={sentModel()} branding={brand('mulberry')} />
      </IntlProvider>,
    );
    expect(screen.getByRole('link', { name: 'powered by Credalent' }).className).toContain('text-accent-mulberry');
  });

  it("with no branding, and on a dead link, the header is Credalent's and names no workspace", () => {
    branded(null);
    expect(document.querySelector('[data-accent]')).toBeNull();
    expect(screen.getByRole('link', { name: 'Credalent' }).getAttribute('href')).toBe('/');
    expect(screen.queryByText('powered by Credalent')).toBeNull();
    cleanup();
    render(
      <IntlProvider {...intl}>
        <PortalGone message="This link has expired." />
      </IntlProvider>,
    );
    expect(screen.getByRole('link', { name: 'Credalent' })).toBeTruthy();
    expect(screen.queryByText(/Gulf Talent Partners/)).toBeNull();
  });

  it('in the recruiter\'s preview, "powered by Credalent" is no link: the recruiter stays on their page', () => {
    branded(brand('amber'), model({ preview: true }));
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('powered by Credalent').className).toContain('text-accent-amber');
  });
});

// AIV-P1-455, AIV-P1-466: a competency ask is the job's own words, never the candidate's: stated plainly, unmarked.
// AIV-P1-512: the artboard's reassurances.
describe('the portal page: the reassuring lines', () => {
  it('says declining costs nothing, offers a drop zone and shows the three trust lines', () => {
    show(model());
    expect(screen.getByText('Choosing not to share costs you nothing.')).toBeTruthy();
    expect(
      screen.getByText(/How your work is read stays as it is\. The interviewer may ask about it instead\./),
    ).toBeTruthy();
    expect(screen.getByText('Or drop a file')).toBeTruthy();
    for (const line of ['Only the hiring team sees it', 'Stored in the UAE', 'You can ask for it to be deleted'])
      expect(screen.getByText(line)).toBeTruthy();
  });
});

describe('the portal page: a competency ask', () => {
  it('lists the ask by its competency and rubric line, under "What would show it:", with no "in your words" mark', () => {
    const ask = {
      competencyId: C1,
      itemId: C1,
      names: ['Retrieval and evaluation'],
      claim: 'Eval sets and retrieval metrics, and how they changed decisions',
      listedProfile: false,
      ask: true,
      link: false,
    };
    const asked = { ...page, candidateName: 'Maria Santos', items: [ask] };
    show(model({ items: { [C1]: item() } }), asked);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Maria, show us work for one thing the job needs',
    );
    const slot = screen.getByRole('region', { name: '1. Retrieval and evaluation' });
    expect(slot.textContent).toContain(
      'What would show it: Eval sets and retrieval metrics, and how they changed decisions',
    );
    expect(slot.textContent).not.toContain('You told us:');
    expect(slot.querySelector('mark')).toBeNull();
  });
});

// AIV-P2-163: the request form's "Practical facts" block on the upload page.
describe('the portal page: practical facts', () => {
  it('a page of only the facts block has its own heading and lead, and asks only the parts asked', () => {
    show(model({ items: {} }), { ...page, items: [], facts: ['notice', 'rightToWork'] });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Youssef, a few questions about your application' }),
    ).toBeTruthy();
    expect(screen.getByText(/They are never scored/)).toBeTruthy();
    const block = within(screen.getByRole('region', { name: /1\. Practical details/ }));
    expect(block.getByLabelText('Notice period, in days')).toBeTruthy();
    expect(block.getByLabelText('Right to work where the job is')).toBeTruthy();
    expect(block.queryByText('Salary expectation, a month')).toBeNull();
    expect(block.queryByText('Shifts you can work')).toBeNull();
  });

  it('a fact breaking its rule is said under the buttons too, and nothing was sent', () => {
    show(model({ phase: 'factsInvalid' }), { ...page, facts: ['notice'] });
    expect(screen.getByText('Check the practical details: a field breaks its rule. Nothing was sent.')).toBeTruthy();
  });
});

// AIV-P1-564 "Candidate portal separates claims from evidence".
describe('the portal page: skills asked for', () => {
  const asked: typeof page = {
    ...page,
    items: [
      {
        ...(page.items[0] as PortalView['items'][number]),
        skills: [{ name: 'Retrieval and reranking', ask: 'Builds a retrieval pipeline' }],
      },
      {
        competencyId: 'c2',
        itemId: 'c2',
        names: ['Data'],
        claim: '',
        listedProfile: false,
        ask: true,
        link: false,
        skills: [{ name: 'SQL', ask: 'Writes analytical queries' }],
      },
    ],
  };

  it('says how many are open with the ask for each, "You told us" apart from "Evidence we can inspect"', () => {
    show(model({ items: { [C1]: item(), c2: item() } }), asked);
    screen.getByText('2 skills still open');
    screen.getByText(/Builds a retrieval pipeline/);
    screen.getByText(/Writes analytical queries/);
    expect(screen.getAllByText('You told us:')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { name: 'Evidence we can inspect' })).toHaveLength(2);
    expect(screen.queryByText(/Asked for:/)).toBeNull();
  });

  it('counts open skills as the send does: a note, a link or the interview choice answers the item', () => {
    show(model({ items: { [C1]: item({ note: 'I did it' }), c2: item() } }), asked);
    screen.getByText('1 skill still open');
    cleanup();
    show(
      model({ items: { [C1]: item({ note: 'I did it' }), c2: item({ link: 'https://x.credalent.example' }) } }),
      asked,
    );
    screen.getByText('Every skill asked for has something from you');
  });

  // SAFETY: mutation check: moved the note's group inside the "Evidence we can inspect" group -> this test failed
  it('keeps what they type about themselves out of "Evidence we can inspect" (AGENTS.md 1.6)', () => {
    show(model());
    const note = 'A short note on how you did it (optional)';
    const inspectable = within(screen.getByRole('group', { name: 'Evidence we can inspect' }));
    inspectable.getByLabelText('Link to the work');
    expect(inspectable.queryByLabelText(note)).toBeNull();
    within(screen.getByRole('group', { name: 'You told us' })).getByLabelText(note);
  });
});

describe('the upload page says AI is used (AIV-P1-241)', () => {
  it('shows the disclosure with the privacy notice linked', () => {
    show(model());
    expect(
      screen.getByText(
        /^Credalent uses AI to summarise evidence for the recruiter\. A person makes every decision\. Your recruiter may review this summary in ChatGPT or Claude\./,
      ),
    ).toBeDefined();
    expect(screen.getByRole('link', { name: /privacy notice/ }).getAttribute('href')).toBe('/privacy');
  });
});

// AIV-P1-783 (F92, F93).
describe('the portal page: a short way to answer', () => {
  const C2 = '0190d4a2-0000-7000-8000-0000000c0e02';
  const two = {
    ...page,
    items: [...page.items, ...page.items.map((i) => ({ ...i, competencyId: C2, itemId: 'item-2' }))],
  };
  const items = { [C1]: item({ note: 'A cache.' }), [C2]: item() };

  it('one press, by keyboard, for everything else, and the page still says declining costs nothing', async () => {
    const onDecline = vi.fn();
    const { container } = show(model({ items, rest: { open: 1, declined: 0, onDecline } }), two);
    const button = screen.getByRole('button', { name: 'I have nothing to add for the other one' });
    button.focus();
    await userEvent.keyboard('{Enter}');
    expect(onDecline).toHaveBeenCalledOnce();
    expect(screen.getByText(/Sharing nothing does not remove you from consideration\./)).toBeTruthy();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('words nothing given at all, says what was marked, and leaves a page of one thing to its own tick', () => {
    show(model({ items: { [C1]: item(), [C2]: item() }, rest: { open: 2, declined: 0, onDecline: vi.fn() } }), two);
    screen.getByRole('button', { name: 'I have nothing to share for these 2 things' });
    cleanup();
    show(model({ items, rest: { open: 0, declined: 7, onDecline: vi.fn() } }), two);
    screen.getByText('7 things are marked “I cannot share this”. You can still change any of them, then send.');
    cleanup();
    show(model({ rest: { open: 1, declined: 0, onDecline: vi.fn() } }));
    expect(screen.queryByRole('button', { name: /^I have nothing/ })).toBeNull();
  });

  // SAFETY: mutation check: counted the items alone in `declinable` -> this test failed ("for these 2 things")
  it('counts a required work sample with the items: one item answered is not "nothing to share"', () => {
    const work = { id: 'q-work', type: 'work_sample', required: true, options: [] };
    const withWork = { ...two, questions: [work] } as unknown as PortalView;
    show(model({ items, rest: { open: 2, declined: 0, onDecline: vi.fn() } }), withWork);
    screen.getByRole('button', { name: 'I have nothing to add for the other 2' });
    cleanup();
    show(model({ items, rest: { open: 3, declined: 0, onDecline: vi.fn() } }), withWork);
    screen.getByRole('button', { name: 'I have nothing to share for these 3 things' });
  });

  it('shows the recruiter’s message as sent; the recruiter’s preview of a draft says where it goes', () => {
    show(model({}), { ...page, message: 'Hi Youssef,\n\nCould you share the caching work?' });
    const message = screen.getByRole('region', { name: 'Message from the hiring team' });
    expect(message.textContent).toContain('Could you share the caching work?');
    cleanup();
    show(model({ preview: true }));
    screen.getByText('Your message shows here once the request is sent.');
    cleanup();
    show(model({}));
    expect(screen.queryByRole('region', { name: 'Message from the hiring team' })).toBeNull();
  });
});
