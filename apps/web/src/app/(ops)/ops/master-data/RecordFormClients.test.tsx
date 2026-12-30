// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import type { CatalogueEditorView } from '@credalent/jobs';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '@credalent/ui/testing';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import type { CatalogueSaveResult, DraftModel } from '@/features/ops/domain/catalogueEditor.ts';
import { tablesModel } from '@/features/ops/domain/masterData.ts';
import {
  CompetencyFormClient,
  JobTypeFormClient,
  PackFormClient,
  PlatformCompetencyFormClient,
} from './RecordFormClients.tsx';

// AIV-P1-568: the master-data records as page forms (DESIGN.md Forms). Synthetic catalogue text only.
const push = vi.fn();
const saveCompetency = vi.fn<(input: unknown) => Promise<CatalogueSaveResult>>();
const savePack = vi.fn<(input: unknown) => Promise<CatalogueSaveResult>>();
const saveJobType = vi.fn<(input: unknown) => Promise<CatalogueSaveResult>>();
const savePlatform = vi.fn<(input: unknown) => Promise<CatalogueSaveResult>>();
const setState = vi.fn<(input: unknown) => Promise<CatalogueSaveResult>>();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock('@/features/ops/services/editCatalogue.ts', () => ({
  saveDraftCompetencyAction: (input: unknown) => saveCompetency(input),
  saveDraftPackAction: (input: unknown) => savePack(input),
  saveDraftJobTypeAction: (input: unknown) => saveJobType(input),
  savePlatformCompetencyAction: (input: unknown) => savePlatform(input),
  setEntryStateAction: (input: unknown) => setState(input),
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  for (const mock of [push, saveCompetency, savePack, saveJobType, savePlatform, setState]) mock.mockReset();
  for (const mock of [saveCompetency, savePack, saveJobType, savePlatform, setState])
    mock.mockResolvedValue({ ok: true });
});
afterEach(cleanup);
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

const published = {
  ...CATALOGUE_V1,
  packs: CATALOGUE_V1.packs.map((p) => ({
    ...p,
    competencies: p.competencies.map((c, position) => ({ ...c, position })),
    hints: p.hints.map((h, position) => ({ ...h, position })),
  })),
} as CatalogueEditorView['published'];
const full = tablesModel({ published, draft: null });
// One kit only: the whole catalogue renders thousands of nodes.
const telecom = full.packs.find((p) => p.key === 'telecom') as DraftModel['packs'][number];
const draft: DraftModel = {
  ...full,
  packs: [telecom],
  usage: {
    jobTypes: { sales: { workspaces: 3, jobs: 12 } },
    packs: {},
    competencies: {},
    skills: {},
    platformCompetencies: {},
    families: {},
  },
};
// Version 1 describes levels 1, 3 and 5 only; the row here has all five, so a save of it is complete (`legacy` has not).
const legacy = telecom.competencies[0] as DraftModel['packs'][number]['competencies'][number];
const row = { ...legacy, levels: { ...legacy.levels, 2: 'Does routine work alone', 4: 'Leads the hard cases' } };
const BACK = '/ops/master-data/industry-packs/telecom';
const REASON = 'Clearer meaning after review';

const editCompetency = (status: typeof row.status = 'live') =>
  show(<CompetencyFormClient draft={draft} packKey="telecom" row={{ ...row, status }} />);
const type = (name: string, text: string) => userEvent.type(screen.getByRole('textbox', { name }), text);
const buttons = () => screen.getAllByRole('button').map((b) => b.textContent);

describe('Scenario Outline: A record is a page form, not a dialog', () => {
  it('a kit competency: cards in two columns, labels above, the shared Field, the levels as a table, no dialog', () => {
    editCompetency();
    expect(screen.queryByRole('dialog')).toBeNull();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Competency definition', 'Where it applies', 'Indicators', 'Linked skills']);
    expect(screen.getByRole('table', { name: 'Scoring guide' })).toBeTruthy();
    // The label is a <label for>, so it is always visible; the help line is wired to the control.
    expect(screen.getByLabelText('Reason for this version').getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Competency definition' }).closest('section')).toBeTruthy();
  });

  it('an industry kit and a job type show their key as "Fixed once saved", read-only, not disabled', () => {
    const pack = draft.packs[0] as DraftModel['packs'][number];
    show(<PackFormClient draft={draft} row={pack} />);
    const key = screen.getByLabelText('Key') as HTMLInputElement;
    expect(key.readOnly).toBe(true);
    expect(key.disabled).toBe(false);
    expect(document.getElementById(key.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Fixed once saved');
    cleanup();
    const jobType = draft.jobTypeEntries[0] as DraftModel['jobTypeEntries'][number];
    show(<JobTypeFormClient draft={draft} row={jobType} />);
    expect((screen.getByLabelText('Key') as HTMLInputElement).readOnly).toBe(true);
    expect(screen.getByText('Fixed once saved')).toBeTruthy();
  });

  it('a new record asks for its key, with what it may hold', () => {
    show(<PackFormClient draft={draft} />);
    const key = screen.getByLabelText('Key') as HTMLInputElement;
    expect(key.readOnly).toBe(false);
    expect(screen.getByText(/3 to 48 lower-case letters/)).toBeTruthy();
  });

  it('levels are a fixed grid of rows, with no add or remove', () => {
    editCompetency();
    for (const word of [
      'Foundation (1 of 5)',
      'Developing (2 of 5)',
      'Proficient (3 of 5)',
      'Advanced (4 of 5)',
      'Expert (5 of 5)',
    ])
      expect(screen.getByRole('textbox', { name: word })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add a level|Remove|Move/ })).toBeNull();
  });
});

describe('Scenario: The footer bar is fixed and shows unsaved changes', () => {
  it('shows "Unsaved changes" once the meaning changes, with Cancel and the one primary right-aligned', async () => {
    editCompetency();
    expect(screen.getByRole('status').textContent).toBe('');
    await userEvent.type(screen.getByRole('textbox', { name: 'What it means' }), ' more');
    expect(screen.getByRole('status').textContent).toBe('Unsaved changes');
    // Cancel and the one primary, Save, with Archive apart at the far left.
    expect(buttons().filter((name) => ['Archive', 'Cancel', 'Save'].includes(name ?? ''))).toEqual([
      'Archive',
      'Cancel',
      'Save',
    ]);
  });

  it('a draft entry and a new one have the same two buttons: no separate draft save (AIV-P1-760)', () => {
    editCompetency('draft');
    expect(buttons().slice(-2)).toEqual(['Cancel', 'Save']);
    expect(screen.queryByRole('button', { name: /draft/i })).toBeNull();
    cleanup();
    show(<CompetencyFormClient draft={draft} packKey="telecom" />);
    expect(buttons().slice(-2)).toEqual(['Cancel', 'Save']);
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
  });

  it('Archive has an icon and a word, and opens the state dialog preset to archived', async () => {
    editCompetency();
    const archive = screen.getByRole('button', { name: 'Archive' });
    expect(archive.querySelector('svg')).toBeTruthy();
    await userEvent.click(archive);
    const dialog = screen.getByRole('dialog', { name: `Change state of ${row.name}` });
    expect((within(dialog).getByRole('radio', { name: /Archived/ }) as HTMLInputElement).checked).toBe(true);
  });
});

describe('Scenario: Leaving without saving is guarded', () => {
  it('Cancel after a change asks "Leave without saving?"; Keep editing stays, Discard changes leaves', async () => {
    editCompetency();
    await userEvent.type(screen.getByRole('textbox', { name: 'What it means' }), ' more');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const dialog = screen.getByRole('dialog', { name: 'Leave without saving?' });
    expect(within(dialog).getAllByRole('button', { name: /Keep editing|Discard changes/ })).toHaveLength(2);
    await waitFor(() =>
      expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Keep editing' })),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(push).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(push).toHaveBeenCalledExactlyOnceWith(BACK);
  });

  // SAFETY: mutation check: made Cancel always ask, even with no changes -> this test failed
  it('a form with no changes leaves silently', async () => {
    editCompetency();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(push).toHaveBeenCalledExactlyOnceWith(BACK);
  });

  it('a click on a link to another page asks too, and a reload gets the browser prompt', async () => {
    show(
      <>
        <Link href="/ops/workspaces">Workspaces</Link>
        <CompetencyFormClient draft={draft} packKey="telecom" row={row} />
      </>,
    );
    await userEvent.type(screen.getByRole('textbox', { name: 'What it means' }), ' more');
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    await userEvent.click(screen.getByRole('link', { name: 'Workspaces' }));
    expect(screen.getByRole('dialog', { name: 'Leave without saving?' })).toBeTruthy();
  });
});

// AIV-P2-200: a button says what it does. A role that may not publish alone only asks a second person.
describe('a role that needs a second person', () => {
  it('the button still reads Save and the bar says a second person approves; a role that may act alone has no such line', async () => {
    const line = 'A second person approves before this goes live.';
    show(<CompetencyFormClient draft={{ ...draft, asks: true }} packKey="telecom" />);
    expect(buttons().slice(-2)).toEqual(['Cancel', 'Save']);
    expect(screen.getByText(line)).toBeTruthy();
    // The keyboard path is the same: the primary is the form's submit button.
    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('type')).toBe('submit');
    cleanup();
    show(<CompetencyFormClient draft={{ ...draft, asks: false }} packKey="telecom" />);
    expect(buttons().slice(-2)).toEqual(['Cancel', 'Save']);
    expect(screen.queryByText(line)).toBeNull();
  });
});

describe('Scenario: Errors say how to fix them', () => {
  it('an empty name: the button was not disabled, focus moves to the name, its error replaces the help', async () => {
    show(<CompetencyFormClient draft={draft} packKey="telecom" />);
    const publish = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(publish.disabled).toBe(false);
    await userEvent.click(publish);
    const name = screen.getByLabelText('Name');
    await waitFor(() => expect(document.activeElement).toBe(name));
    expect(name.getAttribute('aria-invalid')).toBe('true');
    const message = document.getElementById(name.getAttribute('aria-describedby') ?? '');
    expect(message?.textContent).toBe('Add a name for this competency.');
    expect(message?.querySelector('svg')).toBeTruthy();
    expect(saveCompetency).not.toHaveBeenCalled();
    // The reason's help line is replaced by its error too, once publishing asked for it.
    expect(screen.getByLabelText('Reason for this version').getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByText('At least 10 characters. Required to publish a version.')).toBeNull();
  });

  it('an error shows on blur, keeps what was typed and clears when the field is edited', async () => {
    show(<PackFormClient draft={draft} />);
    await userEvent.type(screen.getByLabelText('Key'), 'Bad Key');
    expect(screen.getByLabelText('Key').getAttribute('aria-invalid')).toBeNull();
    await userEvent.tab();
    expect(screen.getByLabelText('Key').getAttribute('aria-invalid')).toBe('true');
    expect((screen.getByLabelText('Key') as HTMLInputElement).value).toBe('Bad Key');
    await userEvent.type(screen.getByLabelText('Key'), 'x');
    expect(screen.getByLabelText('Key').getAttribute('aria-invalid')).toBeNull();
  });

  it('a level left empty shows its error under its own row', async () => {
    editCompetency();
    await userEvent.clear(screen.getByRole('textbox', { name: 'Proficient (3 of 5)' }));
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const level = screen.getByRole('textbox', { name: 'Proficient (3 of 5)' });
    expect(level.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(level.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Describe what this level looks like.',
    );
    expect(screen.getByRole('textbox', { name: 'Foundation (1 of 5)' }).getAttribute('aria-invalid')).toBeNull();
  });

  // AIV-P1-557: a version published before the five levels has no level 2 or 4, so its form starts them empty and
  // publishing needs them: "a save describes all five levels".
  it('an entry published before levels 2 and 4 asks for them, and sends nothing until they are written', async () => {
    show(<CompetencyFormClient draft={draft} packKey="telecom" row={{ ...legacy, status: 'live' }} />);
    expect((screen.getByRole('textbox', { name: 'Developing (2 of 5)' }) as HTMLTextAreaElement).value).toBe('');
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saveCompetency).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Advanced (4 of 5)' }).getAttribute('aria-invalid')).toBe('true');
    await userEvent.type(screen.getByRole('textbox', { name: 'Developing (2 of 5)' }), 'Does routine work alone');
    await userEvent.type(screen.getByRole('textbox', { name: 'Advanced (4 of 5)' }), 'Leads the hard cases');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveCompetency).toHaveBeenCalledOnce());
    expect(saveCompetency.mock.calls[0]?.[0]).toMatchObject({
      levels: { 2: 'Does routine work alone', 4: 'Leads the hard cases' },
    });
  });

  it('indicators are repeating rows: add focuses the new row, remove focuses the next, else the previous, else Add, and they are sent', async () => {
    editCompetency();
    expect(screen.queryByRole('button', { name: /^Move/ })).toBeNull();
    const add = screen.getByRole('button', { name: 'Add an indicator' });
    await userEvent.click(add);
    const first = screen.getByRole('textbox', { name: 'Indicator 1' });
    expect(document.activeElement).toBe(first);
    await userEvent.type(first, 'Tests run in CI');
    await userEvent.click(add);
    await userEvent.type(screen.getByRole('textbox', { name: 'Indicator 2' }), 'Failures are triaged');
    await userEvent.click(add);
    await userEvent.type(screen.getByRole('textbox', { name: 'Indicator 3' }), 'Flaky tests are tracked');
    await userEvent.click(screen.getByRole('button', { name: 'Remove Failures are triaged' }));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Indicator 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Flaky tests are tracked' }));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Indicator 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add a negative indicator' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Negative indicator 1' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add a negative indicator' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add a negative indicator' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Negative indicator 1' }), 'Fixed sleeps in every test');
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveCompetency).toHaveBeenCalledOnce());
    expect(saveCompetency.mock.calls[0]?.[0]).toMatchObject({
      indicators: ['Tests run in CI'],
      negativeIndicators: ['Fixed sleeps in every test'],
    });
  });

  it('an empty indicator row shows its error under its own row', async () => {
    editCompetency();
    await userEvent.click(screen.getByRole('button', { name: 'Add an indicator' }));
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const row1 = screen.getByRole('textbox', { name: 'Indicator 1' });
    expect(row1.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(row1.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Write each indicator in a few words, or remove the empty row.',
    );
    expect(saveCompetency).not.toHaveBeenCalled();
  });

  it('a fairness refusal shows under the field it names, never the refused text elsewhere', async () => {
    saveCompetency.mockResolvedValue({ ok: false, error: 'fairness_origin', field: 'name' });
    editCompetency();
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const name = await screen.findByLabelText('Name');
    await waitFor(() => expect(name.getAttribute('aria-invalid')).toBe('true'));
    expect(document.getElementById(name.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'A competency is something evidence can show, never a nationality or where someone is from.',
    );
    expect(push).not.toHaveBeenCalled();
  });

  it('a refusal that names no field is the first line of the bar; a stale one offers Reload', async () => {
    saveCompetency.mockResolvedValue({ ok: false, error: 'stale', by: 'Theo Platform' });
    editCompetency();
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Theo Platform changed master data. Reload to see the latest.');
    expect(within(alert).getByRole('button', { name: 'Reload' })).toBeTruthy();
  });

  // AIV-P1-761 "A failed save is said in the bar and loses nothing": refused (403) and unreachable.
  it.each([
    ['refused', () => saveCompetency.mockResolvedValue({ ok: false, error: 'failed' })],
    ['unreachable', () => saveCompetency.mockRejectedValue(new Error('offline'))],
  ])('a %s save says so in the bar, keeps what was typed and can be pressed again', async (_, fail) => {
    fail();
    editCompetency();
    const meaning = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'What it means' });
    await userEvent.type(meaning, ' more');
    const typed = meaning.value;
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert.closest('[data-page-bar]')).toBeTruthy();
    expect(alert.textContent?.length).toBeGreaterThan(10);
    expect(meaning.value).toBe(typed);
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Reason for this version' }).value).toBe(REASON);
    expect(push).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(false));
  });

  it('a duplicate looks like the existing entry, with a link, and asks for a reason to go on', async () => {
    savePack.mockResolvedValue({ ok: false, error: 'duplicate', field: 'label', duplicateOf: 'Telecom' });
    show(<PackFormClient draft={draft} />);
    await userEvent.type(screen.getByLabelText('Key'), 'telecom_two');
    await userEvent.type(screen.getByLabelText('Name'), 'Telecom ');
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const notice = (await screen.findByText(/Looks like/)).closest('p') as HTMLElement;
    expect(within(notice).getByRole('link', { name: 'Telecom' }).getAttribute('href')).toBe(
      '/ops/master-data/industry-packs',
    );
    await userEvent.type(screen.getByRole('textbox', { name: 'Why add it anyway' }), 'A second kit on purpose');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(savePack).toHaveBeenLastCalledWith(expect.objectContaining({ duplicateReason: 'A second kit on purpose' }));
  });
});

describe('Scenario: Save is the main save', () => {
  it('Save needs the reason and sends it as the version reason, never as a draft; the primary reads "Saving…" while it saves', async () => {
    const saving = Promise.withResolvers<CatalogueSaveResult>();
    saveCompetency.mockReturnValue(saving.promise);
    editCompetency('draft');
    await userEvent.type(screen.getByRole('textbox', { name: 'What it means' }), ' more');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saveCompetency).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const busy = await screen.findByRole('button', { name: 'Saving…' });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    // A draft entry saved with the primary is moved to published in the same save.
    expect(saveCompetency.mock.calls[0]?.[0]).toMatchObject({ draft: false, reason: REASON, position: row.position });
    saving.resolve({ ok: true });
    await waitFor(() => expect(push).toHaveBeenCalledWith(BACK));
  });
});

describe('Scenario: Retire is a state change', () => {
  it('the dialog says "Used by 12 jobs" and changes none of them, then archives with the reason', async () => {
    show(<JobTypeFormClient draft={draft} row={draft.jobTypeEntries.find((t) => t.key === 'sales')} />);
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    const dialog = screen.getByRole('dialog', { name: 'Change state of Sales' });
    expect(within(dialog).getByText('Used by 12 jobs. Changing its state changes none of them.')).toBeTruthy();
    // A job type is counted by its key.
    expect(within(dialog).queryByText(/Counted by the current name/)).toBeNull();
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Replaced by sales development');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change state' }));
    await waitFor(() => expect(setState).toHaveBeenCalledOnce());
    expect(setState.mock.calls[0]?.[0]).toMatchObject({
      entry: 'jobType',
      jobTypeKey: 'sales',
      to: 'archived',
      reason: 'Replaced by sales development',
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith('/ops/master-data/job-types'));
  });
});

// AIV-P2-244: an archived entry comes back through the same state dialog, always as a draft.
describe('Feature: Restore archived master data', () => {
  const archived = { ...row, status: 'archived' as const };
  const open = async (from: DraftModel = draft) => {
    const view = show(<CompetencyFormClient draft={from} packKey="telecom" row={archived} />);
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
    const restore = screen.getByRole('button', { name: 'Restore' });
    restore.focus();
    await userEvent.keyboard('{Enter}');
    return { view, dialog: screen.getByRole('dialog', { name: `Restore ${row.name}` }) };
  };

  it('the dialog says it comes back as a draft, how many jobs use it (0 too) and sends it to draft', async () => {
    const { view, dialog } = await open();
    expect(
      within(dialog).getByText('It comes back as a draft. It is not offered for new jobs until it is published.'),
    ).toBeTruthy();
    expect(within(dialog).getByText('0 jobs use it now. Restoring changes none of them.')).toBeTruthy();
    // A competency is counted by name, and the dialog says so.
    expect(
      within(dialog).getByText('Counted by the current name, so jobs made before a rename are not included.'),
    ).toBeTruthy();
    expect(within(dialog).queryByRole('radio')).toBeNull();
    expect(within(dialog).queryByText('A second person must agree.')).toBeNull();
    const found = await axe.run(view.baseElement, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(found.violations).toEqual([]);
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), REASON);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(setState).toHaveBeenCalledOnce());
    expect(setState.mock.calls[0]?.[0]).toMatchObject({ entry: 'competency', to: 'draft', reason: REASON });
  });

  it('for a role that needs a second person the button asks; a refusal names what is in the way and keeps the reason', async () => {
    setState.mockResolvedValue({ ok: false, error: 'restore_kit', blockedBy: 'Telecom' });
    const { dialog } = await open({ ...draft, asks: true });
    expect(within(dialog).getByText('A second person must agree.')).toBeTruthy();
    const buttonsShown = within(dialog)
      .getAllByRole('button')
      .map((b) => b.textContent)
      .filter(Boolean);
    expect(buttonsShown.slice(-2)).toEqual(['Cancel', 'Ask to restore']);
    const reason = within(dialog).getByRole('textbox', { name: 'Reason' });
    await userEvent.type(reason, REASON);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ask to restore' }));
    expect(
      await within(dialog).findByText('Its industry kit “Telecom” is archived. Restore the kit first.'),
    ).toBeTruthy();
    expect((reason as HTMLTextAreaElement).value).toBe(REASON);
  });

  it('a reason the server refuses as too short is said under the field, and what was typed stays', async () => {
    setState.mockResolvedValue({ ok: false, error: 'invalid', field: 'reason' });
    const { dialog } = await open();
    const reason = within(dialog).getByRole('textbox', { name: 'Reason' });
    await userEvent.type(reason, 'Short');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    expect(await within(dialog).findByText('Write a reason of at least 10 characters.')).toBeTruthy();
    expect((reason as HTMLTextAreaElement).value).toBe('Short');
  });

  it('the archive dialog says "0 jobs" for an entry no job uses, and "not yet available" when the read failed', async () => {
    editCompetency();
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(screen.getByText('Used by 0 jobs. Changing its state changes none of them.')).toBeTruthy();
    cleanup();
    show(<CompetencyFormClient draft={{ ...draft, usage: null }} packKey="telecom" row={row} />);
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(screen.getByText('Jobs that use it: not yet available.')).toBeTruthy();
  });
});

// AIV-P1-683: the job type's default competencies and the competency editor. Synthetic catalogue text only.
const LEVELS5 = { 1: 'Follows a guide', 2: 'Works with help', 3: 'Works alone', 4: 'Leads others', 5: 'Sets the bar' };
const platform = (key: string, name: string, status: DraftModel['competencyEntries'][number]['status']) => ({
  key,
  name,
  meaning: `${name} done well.`,
  evidence: 'Shipped work',
  levels: LEVELS5,
  indicators: [],
  negativeIndicators: [],
  status,
  jobTypes: [] as { key: string; label: string }[],
  skills: [] as DraftModel['competencyEntries'][number]['skills'],
});
const withCatalogue: DraftModel = {
  ...draft,
  competencyEntries: [
    { ...platform('system_design', 'System design', 'live'), jobTypes: [{ key: 'sales', label: 'Sales' }] },
    platform('ai_engineering', 'AI engineering', 'live'),
    platform('legacy_ops', 'Legacy operations', 'deprecated'),
    platform('new_idea', 'New idea', 'draft'),
    platform('old_craft', 'Old craft', 'archived'),
  ],
  skillEntries: [
    { ...vectorSkill('python', 'Python'), status: 'live' },
    { ...vectorSkill('pandas', 'Pandas'), status: 'archived' },
  ],
};
function vectorSkill(key: string, name: string) {
  return {
    key,
    name,
    category: 'technical' as const,
    description: 'x',
    levels: LEVELS5,
    aliases: [],
    links: [],
  };
}
const sales = withCatalogue.jobTypeEntries.find((t) => t.key === 'sales') as DraftModel['jobTypeEntries'][number];

describe('Scenario: A job type takes default competencies whose weights total 100', () => {
  it('the picker offers published and deprecated competencies only; a pick fills what is left of 100', async () => {
    show(<JobTypeFormClient draft={withCatalogue} row={{ ...sales, defaults: [] }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add competency' }));
    const picker = screen.getByRole('dialog', { name: 'Add a default competency' });
    expect(
      within(picker)
        .getAllByRole('button', { name: /^(?!Close)/ })
        .map((b) => b.textContent),
    ).toEqual(['AI engineering', 'Legacy operations', 'System design']);
    await userEvent.type(within(picker).getByRole('searchbox', { name: 'Search competencies' }), 'system');
    await userEvent.click(within(picker).getByRole('button', { name: 'System design' }));
    const table = screen.getByRole('table', { name: 'Default competencies' });
    expect(within(table).getByRole('link', { name: 'System design' }).getAttribute('href')).toBe(
      '/ops/master-data/competencies/system_design/edit',
    );
    expect(within(table).getAllByText('100%')).toHaveLength(2);
    expect(within(table).getByText('Required')).toBeTruthy();
  });

  // SAFETY: mutation check: removed the total check from checkJobType -> this test failed (the save was sent)
  it('weights of 95% refuse to publish with "Weights must total 100%." and focus the table', async () => {
    const defaults = [
      { competency: 'system_design', weightPercent: 60, levelNeeded: 4, type: 'mandatory' as const },
      { competency: 'ai_engineering', weightPercent: 35, levelNeeded: 3, type: 'desirable' as const },
    ];
    show(<JobTypeFormClient draft={withCatalogue} row={{ ...sales, defaults }} />);
    const table = screen.getByRole('table', { name: 'Default competencies' });
    expect(within(table).getByText('95%')).toBeTruthy();
    expect(within(table).getByText('Weights must total 100%.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saveJobType).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement?.contains(table)).toBe(true));
    // The pencil opens the row's weight, level and requirement.
    await userEvent.click(screen.getByRole('button', { name: 'Edit AI engineering' }));
    const edit = screen.getByRole('dialog', { name: 'Edit AI engineering' });
    await userEvent.clear(within(edit).getByRole('spinbutton', { name: 'Weight (%)' }));
    await userEvent.type(within(edit).getByRole('spinbutton', { name: 'Weight (%)' }), '40');
    await userEvent.click(within(edit).getByRole('radio', { name: 'Required' }));
    await userEvent.click(within(edit).getByRole('button', { name: 'Done' }));
    expect(within(table).getAllByText('100%')).toHaveLength(1);
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveJobType).toHaveBeenCalledOnce());
    expect(saveJobType.mock.calls[0]?.[0]).toMatchObject({
      key: 'sales',
      competencies: [defaults[0], { ...defaults[1], weightPercent: 40, type: 'mandatory' }],
    });
  });

  it('remove takes the row out and focus goes to Add competency', async () => {
    const defaults = [{ competency: 'system_design', weightPercent: 100, levelNeeded: 4, type: 'mandatory' as const }];
    show(<JobTypeFormClient draft={withCatalogue} row={{ ...sales, defaults }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove System design' }));
    expect(screen.getByText('No default competencies yet.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add competency' }));
  });
});

describe('Scenario: A competency is defined once, with its levels and linked skills', () => {
  it('a new competency: its key follows the name, five levels, a linked skill; it is sent whole', async () => {
    show(<PlatformCompetencyFormClient draft={withCatalogue} />);
    await type('Name', 'Data engineering');
    expect((screen.getByLabelText('Key') as HTMLInputElement).value).toBe('data_engineering');
    await type('Description', 'Moves and shapes data reliably.');
    await type('Evidence expected', 'Pipelines in production');
    for (const word of [
      'Foundation (1 of 5)',
      'Developing (2 of 5)',
      'Proficient (3 of 5)',
      'Advanced (4 of 5)',
      'Expert (5 of 5)',
    ])
      await type(word, `${word} looks like this`);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search skills' }), 'p');
    // Archived skills are never offered.
    expect(screen.queryByRole('button', { name: 'Link Pandas' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Link Python' }));
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Core or supporting for Python' }), 'Core');
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(savePlatform).toHaveBeenCalledOnce());
    expect(savePlatform.mock.calls[0]?.[0]).toMatchObject({
      adding: true,
      key: 'data_engineering',
      name: 'Data engineering',
      meaning: 'Moves and shapes data reliably.',
      evidence: 'Pipelines in production',
      skills: [{ skill: 'python', importance: 3, role: 'fundamental' }],
      indicators: [],
    });
    expect(push).toHaveBeenCalledWith('/ops/master-data/competencies');
  });

  it('archiving one that job types use is refused, saying how many use it', async () => {
    setState.mockResolvedValue({ ok: false, error: 'competency_in_use' });
    const used = withCatalogue.competencyEntries[0] as DraftModel['competencyEntries'][number];
    show(<PlatformCompetencyFormClient draft={withCatalogue} row={used} />);
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    const dialog = screen.getByRole('dialog', { name: 'Change state of System design' });
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Replaced by a clearer one');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change state' }));
    expect(await within(dialog).findByText('Used by 1 job type. Remove it from them first.')).toBeTruthy();
  });

  it('an edit: the key is locked, and the job types that use it are listed as links', () => {
    const used = withCatalogue.competencyEntries[0] as DraftModel['competencyEntries'][number];
    show(<PlatformCompetencyFormClient draft={withCatalogue} row={used} />);
    expect((screen.getByLabelText('Key') as HTMLInputElement).readOnly).toBe(true);
    expect(screen.getByRole('heading', { name: 'Used by 1 job type' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sales' }).getAttribute('href')).toBe(
      '/ops/master-data/job-types/sales/edit',
    );
  });
});

describe('AIV-P1-686: a kit competency links skills from its editor', () => {
  const sql = { ...vectorSkill('sql', 'SQL'), status: 'live' as const };
  const kit = { ...withCatalogue, skillEntries: [...withCatalogue.skillEntries, sql] };
  const linked = { ...row, skills: [{ skill: 'python', name: 'Python', importance: 2, role: 'supporting' as const }] };

  // The form posts its links on every save, so a page model that missed them would wipe them.
  it('the page model gives a kit competency the skills linked to it by its kit and name, and no others', () => {
    const link = { competency: `  ${legacy.name.toUpperCase()}`, importance: 4, role: 'fundamental' as const };
    const skill = (key: string, packKey: string | null) => ({
      ...vectorSkill(key, key),
      state: 'published' as const,
      links: [{ ...link, packKey }],
    });
    const model = tablesModel({
      published: {
        ...published,
        skills: [skill('python', 'telecom'), skill('sql', null), skill('kafka', 'another_kit')],
      } as CatalogueEditorView['published'],
      draft: null,
    });
    expect(model.packs.find((p) => p.key === 'telecom')?.competencies[0]?.skills).toEqual([
      { skill: 'python', name: 'python', importance: 4, role: 'fundamental' },
    ]);
  });

  it('Scenario: Existing kit links are shown, with their role and importance', () => {
    show(<CompetencyFormClient draft={kit} packKey="telecom" row={linked} />);
    const table = within(screen.getByRole('table', { name: 'Linked skills' }));
    expect(table.getByRole('cell', { name: 'Python' })).toBeTruthy();
    expect(table.getByRole('combobox', { name: 'Core or supporting for Python' }).textContent).toContain('Supporting');
    expect(table.getByRole('combobox', { name: 'Importance of Python' }).textContent).toContain('2');
  });

  it('Scenario: Link a skill and publish; an archived or already linked skill is not offered', async () => {
    show(<CompetencyFormClient draft={kit} packKey="telecom" row={linked} />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search skills' }), 'p');
    expect(screen.queryByRole('button', { name: 'Link Pandas' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Link Python' })).toBeNull();
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search skills' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search skills' }), 'sql');
    await userEvent.click(screen.getByRole('button', { name: 'Link SQL' }));
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Core or supporting for SQL' }), 'Core');
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Importance of SQL' }), '4');
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveCompetency).toHaveBeenCalledOnce());
    expect(saveCompetency.mock.calls[0]?.[0]).toMatchObject({
      packKey: 'telecom',
      position: row.position,
      skills: [
        { skill: 'python', importance: 2, role: 'supporting' },
        { skill: 'sql', importance: 4, role: 'fundamental' },
      ],
    });
  });

  it('Scenario: Remove a link and publish; a failed save keeps the edit and says why', async () => {
    saveCompetency.mockResolvedValue({ ok: false, error: 'link_target', field: 'skills' });
    show(<CompetencyFormClient draft={kit} packKey="telecom" row={linked} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove Python' }));
    expect(screen.getByText('No skills linked yet.')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveCompetency).toHaveBeenCalledOnce());
    expect(saveCompetency.mock.calls[0]?.[0]).toMatchObject({ skills: [] });
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByText('No skills linked yet.')).toBeTruthy();
    expect(document.getElementById('linked-skills-error')?.textContent).toBeTruthy();
  });
});
