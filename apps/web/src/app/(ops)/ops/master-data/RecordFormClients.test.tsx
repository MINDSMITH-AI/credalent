// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import type { CatalogueEditorView } from '@credalent/jobs';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import type { CatalogueSaveResult, DraftModel } from '@/features/ops/domain/catalogueEditor.ts';
import { tablesModel } from '@/features/ops/domain/masterData.ts';
import { CompetencyFormClient, JobTypeFormClient, PackFormClient } from './RecordFormClients.tsx';

// AIV-P1-568: the master-data records as page forms (DESIGN.md Forms). Synthetic catalogue text only.
const push = vi.fn();
const saveCompetency = vi.fn<(input: unknown) => Promise<CatalogueSaveResult>>();
const savePack = vi.fn<(input: unknown) => Promise<CatalogueSaveResult>>();
const saveJobType = vi.fn<(input: unknown) => Promise<CatalogueSaveResult>>();
const setState = vi.fn<(input: unknown) => Promise<CatalogueSaveResult>>();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock('@/features/ops/services/editCatalogue.ts', () => ({
  saveDraftCompetencyAction: (input: unknown) => saveCompetency(input),
  saveDraftPackAction: (input: unknown) => savePack(input),
  saveDraftJobTypeAction: (input: unknown) => saveJobType(input),
  setEntryStateAction: (input: unknown) => setState(input),
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  for (const mock of [push, saveCompetency, savePack, saveJobType, setState]) mock.mockReset();
  for (const mock of [saveCompetency, savePack, saveJobType, setState]) mock.mockResolvedValue({ ok: true });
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
  usage: { jobTypes: { sales: { workspaces: 3, jobs: 12 } }, packs: {}, competencies: {} },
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
  it('a competency: sections as cards, labels above, the shared Field, no dialog', () => {
    editCompetency();
    expect(screen.queryByRole('dialog')).toBeNull();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Competency', 'Meaning and levels', 'Where it applies', 'Indicators', 'Publish']);
    const form = screen.getByRole('textbox', { name: 'Name' }).closest('form') as HTMLElement;
    expect(form.className).toContain('max-w-200');
    // The label is a <label for>, so it is always visible; the help line is wired to the control.
    expect(screen.getByLabelText('Reason for this version').getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Competency' }).closest('section')).toBeTruthy();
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
    // A published entry has no draft beside it: Cancel and the primary, with Archive apart at the far left.
    expect(
      buttons().filter((name) => ['Archive', 'Cancel', 'Save draft', 'Publish version'].includes(name ?? '')),
    ).toEqual(['Archive', 'Cancel', 'Publish version']);
    expect(screen.getAllByRole('button', { name: 'Publish version' })).toHaveLength(1);
  });

  it('a draft entry also offers "Save draft", before the primary; an add offers "Add as draft"', () => {
    editCompetency('draft');
    expect(buttons().slice(-3)).toEqual(['Cancel', 'Save draft', 'Publish version']);
    cleanup();
    show(<CompetencyFormClient draft={draft} packKey="telecom" />);
    expect(buttons().slice(-3)).toEqual(['Cancel', 'Add as draft', 'Publish version']);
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

describe('Scenario: Errors say how to fix them', () => {
  it('an empty name: the button was not disabled, focus moves to the name, its error replaces the help', async () => {
    show(<CompetencyFormClient draft={draft} packKey="telecom" />);
    const publish = screen.getByRole('button', { name: 'Publish version' }) as HTMLButtonElement;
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
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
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
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    expect(saveCompetency).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Advanced (4 of 5)' }).getAttribute('aria-invalid')).toBe('true');
    await userEvent.type(screen.getByRole('textbox', { name: 'Developing (2 of 5)' }), 'Does routine work alone');
    await userEvent.type(screen.getByRole('textbox', { name: 'Advanced (4 of 5)' }), 'Leads the hard cases');
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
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
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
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
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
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
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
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
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Theo Platform changed master data. Reload to see the latest.');
    expect(within(alert).getByRole('button', { name: 'Reload' })).toBeTruthy();
  });

  it('a duplicate looks like the existing entry, with a link, and asks for a reason to go on', async () => {
    savePack.mockResolvedValue({ ok: false, error: 'duplicate', field: 'label', duplicateOf: 'Telecom' });
    show(<PackFormClient draft={draft} />);
    await userEvent.type(screen.getByLabelText('Key'), 'telecom_two');
    await userEvent.type(screen.getByLabelText('English label'), 'Telecom ');
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    const notice = (await screen.findByText(/Looks like/)).closest('p') as HTMLElement;
    expect(within(notice).getByRole('link', { name: 'Telecom' }).getAttribute('href')).toBe(
      '/ops/master-data/industry-packs',
    );
    await userEvent.type(screen.getByRole('textbox', { name: 'Why add it anyway' }), 'A second kit on purpose');
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    expect(savePack).toHaveBeenLastCalledWith(expect.objectContaining({ duplicateReason: 'A second kit on purpose' }));
  });

  it('a job type needs exactly four starters: the error sits under the starters', async () => {
    show(<JobTypeFormClient draft={draft} />);
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    const group = screen.getByRole('group', { name: 'Starter competencies' });
    expect(within(group).getByText('Add exactly four starter competencies.')).toBeTruthy();
    expect(screen.getByLabelText('Starter competency 4').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('Scenario: Add as draft', () => {
  it('sends the entry as a draft, with the reason only if one was given, and leaves for the kit', async () => {
    show(<CompetencyFormClient draft={draft} packKey="telecom" />);
    await type('Name', 'Claims processing systems');
    await type('What it means', 'Builds the systems that take a claim from notice to payment.');
    await type('Evidence that counts', 'Claims workflow code and tests');
    for (const word of [
      'Foundation (1 of 5)',
      'Developing (2 of 5)',
      'Proficient (3 of 5)',
      'Advanced (4 of 5)',
      'Expert (5 of 5)',
    ])
      await type(word, `${word} looks like this`);
    // Applies to is the first group; Default suggestion for repeats the same names.
    await userEvent.click(screen.getAllByRole('checkbox', { name: draft.jobTypes[0]?.label ?? '' })[0] as HTMLElement);
    await userEvent.click(screen.getByRole('button', { name: 'Add as draft' }));
    await waitFor(() => expect(saveCompetency).toHaveBeenCalledOnce());
    const sent = saveCompetency.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(sent).toMatchObject({ draft: true, packKey: 'telecom', position: null, version: draft.version });
    expect(sent).not.toHaveProperty('reason');
    expect(push).toHaveBeenCalledExactlyOnceWith(BACK);
  });

  it('"Publish version" needs the reason and sends it as the version reason; the primary reads "Publishing…" while it saves', async () => {
    const saving = Promise.withResolvers<CatalogueSaveResult>();
    saveCompetency.mockReturnValue(saving.promise);
    editCompetency('draft');
    await userEvent.type(screen.getByRole('textbox', { name: 'What it means' }), ' more');
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    expect(saveCompetency).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText('Reason for this version'), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    const busy = await screen.findByRole('button', { name: 'Publishing…' });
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
